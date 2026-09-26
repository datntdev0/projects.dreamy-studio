use crate::features::library::images::ImageFormat;
use crate::features::library::images::probe;
use crate::features::pipeline::agent::Captured;
use crate::features::pipeline::agent::ClientError;
use crate::features::pipeline::agent::codex_events;
use crate::features::pipeline::agent::failed;
use crate::features::pipeline::agent::failure_detail;
use crate::features::pipeline::agent::feed_stdin;
use crate::features::pipeline::agent::launcher;
use crate::features::pipeline::agent::wait_failure;
use crate::features::pipeline::agent::work_dir;
use crate::features::pipeline::usage::StreamReply;
use crate::features::settings::agent::CliSpec;
use crate::features::settings::agent::spec;
use crate::features::settings::probe::installed;
use crate::features::settings::repository::SettingsRepository;
use crate::shared::process::WaitError;
use crate::shared::process::failure_snippet;
use crate::shared::process::join_text;
use crate::shared::process::spawn_reader;
use crate::shared::process::wait_cancellable;
use std::ffi::OsString;
use std::fs;
use std::io::BufRead;
use std::io::BufReader;
use std::path::Path;
use std::path::PathBuf;
use std::process::ChildStdout;
use std::process::ExitStatus;
use std::process::Stdio;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::sync::mpsc;
use std::sync::mpsc::Receiver;
use std::sync::mpsc::Sender;
use std::thread;
use std::time::Duration;
use std::time::Instant;
use std::time::SystemTime;

const CODEX_ID: &str = "codex";
const RUN_TIMEOUT: Duration = Duration::from_secs(360);
const DRAIN_TIMEOUT: Duration = Duration::from_secs(5);
const EXPECTED_DURATION: Duration = Duration::from_secs(60);
const SPAWNED_PROGRESS: u8 = 10;
const STARTED_PROGRESS: u8 = 20;
const WAITING_PROGRESS: u8 = 90;
const FINISHED_PROGRESS: u8 = 100;
const IMAGES_DIR: &str = "generated_images";
const IMAGE_EXTENSION: &str = "png";
const THREAD_STARTED: &str = "\"thread.started\"";
const SIGN_IN_HINT: &str = "Sign in Codex CLI with a ChatGPT Plus account in Settings > Agents.";
const BASE_ARGS: [&str; 6] = [
    "exec",
    "--json",
    "--skip-git-repo-check",
    "--ephemeral",
    "--sandbox",
    "read-only",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CodexImageRequest {
    pub prompt: String,
    pub aspect: String,
    pub images: Vec<PathBuf>,
    pub out: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CodexImageResult {
    pub width: u32,
    pub height: u32,
    pub thread_id: String,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct CodexImageGenerator {
    repository: SettingsRepository,
}

impl CodexImageGenerator {
    pub fn new(repository: SettingsRepository) -> Self {
        Self { repository }
    }

    pub fn generate(
        &self,
        request: &CodexImageRequest,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<CodexImageResult, ClientError> {
        if cancel.load(Ordering::SeqCst) {
            return Err(ClientError::Cancelled);
        }
        let cli = spec(CODEX_ID).ok_or_else(|| failed("Codex CLI is not supported."))?;
        let data_dir = self.repository.data_dir();
        let Exited { status, captured } = self.run(cli, &data_dir, request, progress, cancel)?;
        let reply = codex_events(&captured.stdout);
        let images = reply
            .session
            .as_deref()
            .map(|id| cli.profile_dir(&data_dir).join(IMAGES_DIR).join(id));
        let result = status
            .map_err(wait_failure)
            .and_then(|_| collect(cli, &captured, reply, images.as_deref(), request));
        if let Some(dir) = images {
            let _ = fs::remove_dir_all(dir);
        }
        if result.is_ok() {
            progress(FINISHED_PROGRESS);
        }
        result
    }

    fn run(
        &self,
        cli: &CliSpec,
        data_dir: &Path,
        request: &CodexImageRequest,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<Exited, ClientError> {
        let path = installed(cli).map_err(failed)?;
        let mut command = launcher(cli, &path, data_dir).map_err(failed)?;
        command
            .args(args_of(request, &work_dir(data_dir)))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = command
            .spawn()
            .map_err(|error| failed(format!("Could not run {}: {error}", cli.name)))?;
        let writer = feed_stdin(&mut child, instruction_of(request));
        let mut watch = Watch::new(child.stdout.take());
        let stderr = spawn_reader(child.stderr.take());
        progress(SPAWNED_PROGRESS);
        let status = wait_cancellable(&mut child, RUN_TIMEOUT, cancel, &mut || {
            watch.tick(progress)
        });
        if let Some(writer) = writer {
            let _ = writer.join();
        }
        let captured = Captured {
            success: status.as_ref().is_ok_and(ExitStatus::success),
            status: status
                .as_ref()
                .map(ExitStatus::to_string)
                .unwrap_or_default(),
            stdout: watch.finish(),
            stderr: join_text(stderr),
        };
        Ok(Exited { status, captured })
    }
}

struct Exited {
    status: Result<ExitStatus, WaitError>,
    captured: Captured,
}

struct Watch {
    lines: Receiver<String>,
    stdout: String,
    started: Option<Instant>,
    reported: u8,
}

impl Watch {
    fn new(stream: Option<ChildStdout>) -> Self {
        let (sender, lines) = mpsc::channel();
        thread::spawn(move || forward_lines(stream, sender));
        Self {
            lines,
            stdout: String::new(),
            started: None,
            reported: SPAWNED_PROGRESS,
        }
    }

    fn tick(&mut self, progress: &dyn Fn(u8)) {
        self.drain();
        let value = self.estimate();
        if value > self.reported {
            self.reported = value;
            progress(value);
        }
    }

    fn drain(&mut self) {
        while let Ok(line) = self.lines.try_recv() {
            self.absorb(line);
        }
    }

    fn absorb(&mut self, line: String) {
        if self.started.is_none() && line.contains(THREAD_STARTED) {
            self.started = Some(Instant::now());
        }
        self.stdout.push_str(&line);
        self.stdout.push('\n');
    }

    fn estimate(&self) -> u8 {
        let Some(started) = self.started else {
            return SPAWNED_PROGRESS;
        };
        let span = f64::from(WAITING_PROGRESS - STARTED_PROGRESS);
        let ratio = started.elapsed().as_secs_f64() / EXPECTED_DURATION.as_secs_f64();
        let value = f64::from(STARTED_PROGRESS) + span * ratio.min(1.0);
        value as u8
    }

    fn finish(mut self) -> String {
        while let Ok(line) = self.lines.recv_timeout(DRAIN_TIMEOUT) {
            self.absorb(line);
        }
        self.stdout
    }
}

fn forward_lines(stream: Option<ChildStdout>, sender: Sender<String>) {
    let Some(stream) = stream else {
        return;
    };
    for line in BufReader::new(stream).lines().map_while(Result::ok) {
        if sender.send(line).is_err() {
            return;
        }
    }
}

fn args_of(request: &CodexImageRequest, work: &Path) -> Vec<OsString> {
    let mut args: Vec<OsString> = BASE_ARGS.iter().map(OsString::from).collect();
    args.extend(["-C".into(), work.as_os_str().to_os_string()]);
    for image in &request.images {
        args.extend(["-i".into(), image.as_os_str().to_os_string()]);
    }
    args.push("-".into());
    args
}

fn instruction_of(request: &CodexImageRequest) -> String {
    let reference = match request.images.len() {
        0 => "",
        1 => " Use the attached image as the reference image.",
        _ => " Use the attached images as reference images.",
    };
    format!(
        "Use the built-in image_gen tool to generate 1 image in {} aspect ratio.{reference} \
         Prompt, use exactly, no changes: {}",
        aspect_words(&request.aspect),
        request.prompt
    )
}

fn aspect_words(aspect: &str) -> String {
    match aspect {
        "1:1" => "a square 1:1".to_string(),
        "3:2" => "a landscape 3:2".to_string(),
        "2:3" => "a portrait 2:3".to_string(),
        other => format!("a {other}"),
    }
}

fn collect(
    cli: &CliSpec,
    captured: &Captured,
    reply: StreamReply,
    images: Option<&Path>,
    request: &CodexImageRequest,
) -> Result<CodexImageResult, ClientError> {
    if !captured.success {
        return Err(failed(failure_detail(cli, captured)));
    }
    let message = reply.text.unwrap_or_default();
    let (Some(thread_id), Some(source)) = (reply.session, images.and_then(newest_image)) else {
        return Err(failed(missing_image(cli, &message)));
    };
    let (width, height) = save(&source, &request.out)?;
    Ok(CodexImageResult {
        width,
        height,
        thread_id,
        message,
    })
}

fn missing_image(cli: &CliSpec, message: &str) -> String {
    let detail = failure_snippet(message, "");
    if detail.is_empty() {
        format!("{} did not generate an image. {SIGN_IN_HINT}", cli.name)
    } else {
        format!(
            "{} did not generate an image: {detail} {SIGN_IN_HINT}",
            cli.name
        )
    }
}

fn newest_image(dir: &Path) -> Option<PathBuf> {
    fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == IMAGE_EXTENSION))
        .max_by_key(|path| modified_of(path))
}

fn modified_of(path: &Path) -> SystemTime {
    fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .unwrap_or(SystemTime::UNIX_EPOCH)
}

fn save(source: &Path, out: &Path) -> Result<(u32, u32), ClientError> {
    let bytes = fs::read(source)
        .map_err(|error| failed(format!("Could not read {}: {error}", source.display())))?;
    let size = probe(&bytes, ImageFormat::Png).map_err(|error| failed(error.detail))?;
    fs::write(out, &bytes)
        .map_err(|error| failed(format!("Could not save {}: {error}", out.display())))?;
    Ok(size)
}
