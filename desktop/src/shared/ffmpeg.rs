use crate::infra::startup::manifest::installed_executable;
use crate::shared::config;
use crate::shared::process::failure_snippet;
use crate::shared::process::hide_window;
use crate::shared::process::join_text;
use crate::shared::process::spawn_reader;
use crate::shared::process::terminate;
use std::ffi::OsString;
use std::io;
use std::io::Read;
use std::path::Path;
use std::path::PathBuf;
use std::process::Command;
use std::process::Stdio;

const FFMPEG_MISSING: &str = "ffmpeg is not installed; restart Dreamy Studio to finish setup";
const FFMPEG_ITEM: &str = "ffmpeg";
const STREAM_CHUNK: usize = 1 << 18;

pub fn sidecar_path() -> Result<PathBuf, String> {
    installed_executable(config::current(), FFMPEG_ITEM).ok_or_else(|| FFMPEG_MISSING.to_string())
}

pub fn wav_args(input: &Path, output: &Path, options: &[String]) -> Vec<OsString> {
    let mut args: Vec<OsString> = ["-v", "error", "-nostdin", "-y", "-i"]
        .iter()
        .map(OsString::from)
        .collect();
    args.push(input.as_os_str().to_os_string());
    args.extend(options.iter().map(OsString::from));
    args.extend(
        ["-c:a", "pcm_s16le", "-f", "wav"]
            .iter()
            .map(OsString::from),
    );
    args.push(output.as_os_str().to_os_string());
    args
}

pub fn run(args: &[OsString]) -> Result<(), String> {
    capture(args).map(|_| ())
}

pub fn capture(args: &[OsString]) -> Result<Vec<u8>, String> {
    let mut command = Command::new(sidecar_path()?);
    command.args(args).stdin(Stdio::null());
    hide_window(&mut command);
    let output = command.output().map_err(|error| error.to_string())?;
    if output.status.success() {
        return Ok(output.stdout);
    }
    Err(failure_text(
        &String::from_utf8_lossy(&output.stdout),
        &String::from_utf8_lossy(&output.stderr),
    ))
}

pub fn stream_report(path: &Path) -> Result<String, String> {
    let mut command = Command::new(sidecar_path()?);
    command
        .args(["-hide_banner", "-nostdin", "-i"])
        .arg(path)
        .stdin(Stdio::null());
    hide_window(&mut command);
    let output = command.output().map_err(|error| error.to_string())?;
    Ok(String::from_utf8_lossy(&output.stderr).into_owned())
}

pub fn stream(args: &[OsString], consume: &mut dyn FnMut(&[u8])) -> Result<(), String> {
    let mut command = Command::new(sidecar_path()?);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_window(&mut command);
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let errors = spawn_reader(child.stderr.take());
    let consumed = consume_all(child.stdout.take(), consume);
    if consumed.is_err() {
        terminate(&mut child);
    }
    let status = child.wait().map_err(|error| error.to_string())?;
    let errors = join_text(errors);
    consumed.map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(failure_text("", &errors))
    }
}

fn consume_all<R: Read>(stream: Option<R>, consume: &mut dyn FnMut(&[u8])) -> io::Result<()> {
    let Some(mut stream) = stream else {
        return Ok(());
    };
    let mut chunk = vec![0; STREAM_CHUNK];
    loop {
        let length = stream.read(&mut chunk)?;
        if length == 0 {
            return Ok(());
        }
        consume(&chunk[..length]);
    }
}

fn failure_text(stdout: &str, stderr: &str) -> String {
    format!("ffmpeg failed: {}", failure_snippet(stdout, stderr))
}
