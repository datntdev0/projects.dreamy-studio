use std::io;
use std::io::Read;
use std::process::Child;
use std::process::Command;
use std::process::ExitStatus;
use std::process::Output;
use std::process::Stdio;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::thread;
use std::thread::JoinHandle;
use std::time::Duration;
use std::time::Instant;

#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DETAIL_LIMIT: usize = 400;
const POLL_INTERVAL: Duration = Duration::from_millis(25);
const CANCEL_POLL_INTERVAL: Duration = Duration::from_millis(50);

#[derive(Debug)]
pub enum WaitError {
    Cancelled,
    TimedOut(Duration),
    Failed(io::Error),
}

pub fn failure_snippet(stdout: &str, stderr: &str) -> String {
    let source = if stderr.trim().is_empty() {
        stdout
    } else {
        stderr
    };
    source.trim().chars().take(DETAIL_LIMIT).collect()
}

#[cfg(windows)]
pub fn hide_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    command.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
pub fn hide_window(_command: &mut Command) {}

#[cfg(windows)]
pub fn kill_tree(pid: u32) {
    use std::os::windows::process::CommandExt;
    let pid_text = pid.to_string();
    let mut command = Command::new("taskkill");
    command
        .args(["/PID", pid_text.as_str(), "/T", "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW);
    let _ = command.status();
}

#[cfg(not(windows))]
pub fn kill_tree(_pid: u32) {}

pub fn terminate(child: &mut Child) {
    kill_tree(child.id());
    let _ = child.kill();
    let _ = child.wait();
}

pub fn output_with_timeout(command: &mut Command, timeout: Duration) -> io::Result<Output> {
    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let stdout = spawn_reader(child.stdout.take());
    let stderr = spawn_reader(child.stderr.take());
    let status = wait_until(&mut child, timeout);
    let stdout = join_reader(stdout);
    let stderr = join_reader(stderr);
    Ok(Output {
        status: status?,
        stdout,
        stderr,
    })
}

fn wait_until(child: &mut Child, timeout: Duration) -> io::Result<ExitStatus> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(status);
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                format!(
                    "the command did not finish within {} seconds",
                    timeout.as_secs()
                ),
            ));
        }
        thread::sleep(POLL_INTERVAL);
    }
}

pub fn wait_cancellable(
    child: &mut Child,
    timeout: Duration,
    cancel: &AtomicBool,
    tick: &mut dyn FnMut(),
) -> Result<ExitStatus, WaitError> {
    let deadline = Instant::now() + timeout;
    loop {
        let error = match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) if cancel.load(Ordering::SeqCst) => WaitError::Cancelled,
            Ok(None) if Instant::now() >= deadline => WaitError::TimedOut(timeout),
            Ok(None) => {
                tick();
                thread::sleep(CANCEL_POLL_INTERVAL);
                continue;
            }
            Err(error) => WaitError::Failed(error),
        };
        terminate(child);
        return Err(error);
    }
}

pub fn spawn_reader<R: Read + Send + 'static>(stream: Option<R>) -> JoinHandle<Vec<u8>> {
    thread::spawn(move || read_all(stream))
}

fn read_all<R: Read>(stream: Option<R>) -> Vec<u8> {
    let mut bytes = Vec::new();
    if let Some(mut stream) = stream {
        let _ = stream.read_to_end(&mut bytes);
    }
    bytes
}

pub fn join_reader(reader: JoinHandle<Vec<u8>>) -> Vec<u8> {
    reader.join().unwrap_or_default()
}

pub fn join_text(reader: JoinHandle<Vec<u8>>) -> String {
    String::from_utf8_lossy(&join_reader(reader)).into_owned()
}
