use crate::shared::ffmpeg;
use crate::shared::process::WaitError;
use crate::shared::process::hide_window;
use crate::shared::process::join_text;
use crate::shared::process::spawn_reader;
use crate::shared::process::terminate;
use crate::shared::process::wait_cancellable;
use std::ffi::OsString;
use std::io;
use std::io::BufRead;
use std::io::BufReader;
use std::path::Path;
use std::process::Child;
use std::process::ChildStdin;
use std::process::ChildStdout;
use std::process::Command;
use std::process::ExitStatus;
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::AtomicI64;
use std::sync::atomic::Ordering;
use std::thread;
use std::thread::JoinHandle;
use std::time::Duration;

pub const RENDER_TIMEOUT: Duration = Duration::from_secs(24 * 60 * 60);
const OUT_TIME_KEYS: [&str; 2] = ["out_time_us=", "out_time_ms="];
const TAIL_LINES: usize = 10;
const TAIL_CHARS: usize = 1800;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RunError {
    Cancelled,
    Failed(String),
}

pub fn parse_out_time_us(line: &str) -> Option<i64> {
    OUT_TIME_KEYS
        .iter()
        .find_map(|key| line.trim().strip_prefix(key))
        .and_then(|value| value.trim().parse::<i64>().ok())
        .filter(|value| *value >= 0)
}

fn watch_progress(stdout: Option<ChildStdout>, position: Arc<AtomicI64>) -> JoinHandle<()> {
    thread::spawn(move || {
        let Some(stdout) = stdout else {
            return;
        };
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(value) = parse_out_time_us(&line) {
                position.store(value, Ordering::SeqCst);
            }
        }
    })
}

fn stderr_tail(text: &str) -> String {
    let lines: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect();
    let start = lines.len().saturating_sub(TAIL_LINES);
    let tail = lines[start..].join(" | ");
    let skip = tail.chars().count().saturating_sub(TAIL_CHARS);
    tail.chars().skip(skip).collect()
}

fn failure_text(code: Option<i32>, stderr: &str) -> String {
    let code = code.map_or_else(|| "unknown".to_string(), |code| format!("{code:#x}"));
    format!("ffmpeg exited with code {code}: {}", stderr_tail(stderr))
}

pub fn run_ffmpeg(
    args: &[OsString],
    cwd: &Path,
    cancel: &AtomicBool,
    on_position: &mut dyn FnMut(i64),
) -> Result<(), RunError> {
    let mut child = spawn_ffmpeg(args, cwd, Stdio::null(), Stdio::piped())?;
    let position = Arc::new(AtomicI64::new(0));
    let watcher = watch_progress(child.stdout.take(), position.clone());
    let errors = spawn_reader(child.stderr.take());
    let status = wait_cancellable(&mut child, RENDER_TIMEOUT, cancel, &mut || {
        on_position(position.load(Ordering::SeqCst));
    });
    let _ = watcher.join();
    settle(status, &join_text(errors))
}

pub fn feed_ffmpeg(
    args: &[OsString],
    cwd: &Path,
    cancel: &AtomicBool,
    frames: i64,
    write_frame: &mut dyn FnMut(i64, &mut ChildStdin) -> io::Result<()>,
) -> Result<(), RunError> {
    let mut child = spawn_ffmpeg(args, cwd, Stdio::piped(), Stdio::null())?;
    let errors = spawn_reader(child.stderr.take());
    let fed = feed_frames(child.stdin.take(), cancel, frames, write_frame);
    if cancel.load(Ordering::SeqCst) {
        terminate(&mut child);
        return Err(RunError::Cancelled);
    }
    let status = wait_cancellable(&mut child, RENDER_TIMEOUT, cancel, &mut || {});
    settle(status, &join_text(errors))?;
    fed.map_err(|error| RunError::Failed(error.to_string()))
}

fn feed_frames(
    stdin: Option<ChildStdin>,
    cancel: &AtomicBool,
    frames: i64,
    write_frame: &mut dyn FnMut(i64, &mut ChildStdin) -> io::Result<()>,
) -> io::Result<()> {
    let mut stdin = stdin.ok_or(io::ErrorKind::BrokenPipe)?;
    for index in 0..frames {
        if cancel.load(Ordering::SeqCst) {
            break;
        }
        write_frame(index, &mut stdin)?;
    }
    Ok(())
}

fn spawn_ffmpeg(
    args: &[OsString],
    cwd: &Path,
    stdin: Stdio,
    stdout: Stdio,
) -> Result<Child, RunError> {
    let sidecar = ffmpeg::sidecar_path().map_err(RunError::Failed)?;
    let mut command = Command::new(sidecar);
    command
        .args(args)
        .current_dir(cwd)
        .stdin(stdin)
        .stdout(stdout)
        .stderr(Stdio::piped());
    hide_window(&mut command);
    command
        .spawn()
        .map_err(|error| RunError::Failed(error.to_string()))
}

pub fn settle(status: Result<ExitStatus, WaitError>, stderr: &str) -> Result<(), RunError> {
    match status {
        Ok(status) if status.success() => Ok(()),
        Ok(status) => Err(RunError::Failed(failure_text(status.code(), stderr))),
        Err(WaitError::Cancelled) => Err(RunError::Cancelled),
        Err(WaitError::TimedOut(limit)) => Err(RunError::Failed(format!(
            "ffmpeg did not finish within {} hours",
            limit.as_secs() / 3600
        ))),
        Err(WaitError::Failed(error)) => Err(RunError::Failed(error.to_string())),
    }
}
