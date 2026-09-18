use crate::features::browser::models::BrowserError;
use crate::features::browser::models::BrowserErrorCode;
use crate::infra::logging::Logger;
use crate::shared::process::hide_window;
use crate::shared::process::kill_tree;
use crate::shared::process::terminate;
use serde::Deserialize;
use serde_json::Value;
use serde_json::json;
use std::collections::HashMap;
use std::io::BufRead;
use std::io::BufReader;
use std::io::Write;
use std::path::PathBuf;
use std::process::Child;
use std::process::ChildStderr;
use std::process::ChildStdin;
use std::process::ChildStdout;
use std::process::Command;
use std::process::Stdio;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::sync::mpsc;
use std::sync::mpsc::Receiver;
use std::sync::mpsc::RecvTimeoutError;
use std::sync::mpsc::Sender;
use std::thread;
use std::time::Duration;
use std::time::Instant;

const LOG_TARGET: &str = "browser-worker";
const READY_TIMEOUT: Duration = Duration::from_secs(30);
const CLOSE_TIMEOUT: Duration = Duration::from_secs(10);
const EXIT_TIMEOUT: Duration = Duration::from_secs(5);
const POLL_INTERVAL: Duration = Duration::from_millis(100);
const CANCEL_OP: &str = "cancel";
const CLOSE_OP: &str = "session.close";

type Routes = Arc<Mutex<HashMap<u64, Sender<WorkerEvent>>>>;

pub struct WorkerLaunch {
    pub node: PathBuf,
    pub script: PathBuf,
    pub profile: PathBuf,
    pub show: bool,
}

#[derive(Clone)]
pub struct WorkerHandle {
    pid: u32,
    alive: Arc<AtomicBool>,
}

pub struct BrowserWorker {
    child: Child,
    stdin: ChildStdin,
    routes: Routes,
    alive: Arc<AtomicBool>,
    next_id: u64,
    show: bool,
}

enum WorkerEvent {
    Progress(String, f64),
    Done(Value),
    Failed(BrowserError),
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct WorkerLine {
    id: Option<u64>,
    event: String,
    stage: String,
    progress: f64,
    result: Value,
    code: String,
    message: String,
    level: String,
}

struct StdoutReader {
    routes: Routes,
    alive: Arc<AtomicBool>,
    ready: Option<Sender<()>>,
    logger: Logger,
}

pub fn ignore_progress(_stage: &str, _progress: f64) {}

impl WorkerHandle {
    pub fn is_alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    pub fn kill(&self) {
        if self.is_alive() {
            kill_tree(self.pid);
        }
    }
}

impl BrowserWorker {
    pub fn spawn(launch: &WorkerLaunch, logger: &Logger) -> Result<Self, BrowserError> {
        let mut child = worker_command(launch).spawn().map_err(|error| {
            BrowserError::worker_failed(format!("Cannot start Node.js: {error}"))
        })?;
        let (stdin, stdout, stderr) = match take_pipes(&mut child) {
            Some(pipes) => pipes,
            None => {
                terminate(&mut child);
                return Err(BrowserError::worker_failed(
                    "The browser worker has no pipes.",
                ));
            }
        };
        let routes: Routes = Arc::new(Mutex::new(HashMap::new()));
        let alive = Arc::new(AtomicBool::new(true));
        let (ready, started) = mpsc::channel();
        let reader = StdoutReader {
            routes: routes.clone(),
            alive: alive.clone(),
            ready: Some(ready),
            logger: logger.clone(),
        };
        thread::spawn(move || reader.run(stdout));
        let stderr_logger = logger.clone();
        thread::spawn(move || forward_stderr(stderr, &stderr_logger));
        let worker = Self {
            child,
            stdin,
            routes,
            alive,
            next_id: 1,
            show: launch.show,
        };
        worker.await_ready(&started)?;
        Ok(worker)
    }

    pub fn show(&self) -> bool {
        self.show
    }

    pub fn is_alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    pub fn handle(&self) -> WorkerHandle {
        WorkerHandle {
            pid: self.child.id(),
            alive: self.alive.clone(),
        }
    }

    pub fn request(
        &mut self,
        op: &str,
        args: Value,
        progress: &dyn Fn(&str, f64),
        cancel: &AtomicBool,
    ) -> Result<Value, BrowserError> {
        self.exchange(op, args, progress, cancel, None)
    }

    pub fn close(mut self) {
        if self.is_alive() {
            let idle = AtomicBool::new(false);
            let deadline = Some(Instant::now() + CLOSE_TIMEOUT);
            let _ = self.exchange(CLOSE_OP, json!({}), &ignore_progress, &idle, deadline);
            self.wait_exit();
        }
    }

    fn await_ready(&self, started: &Receiver<()>) -> Result<(), BrowserError> {
        match started.recv_timeout(READY_TIMEOUT) {
            Ok(()) => Ok(()),
            Err(RecvTimeoutError::Timeout) => Err(BrowserError::worker_failed(
                "The browser worker did not become ready in time.",
            )),
            Err(RecvTimeoutError::Disconnected) => Err(BrowserError::worker_failed(
                "The browser worker exited during startup; see the application log.",
            )),
        }
    }

    fn exchange(
        &mut self,
        op: &str,
        args: Value,
        progress: &dyn Fn(&str, f64),
        cancel: &AtomicBool,
        deadline: Option<Instant>,
    ) -> Result<Value, BrowserError> {
        let id = self.take_id();
        let (sender, receiver) = mpsc::channel();
        lock(&self.routes).insert(id, sender);
        let outcome = self
            .send(&json!({ "id": id, "op": op, "args": args }))
            .and_then(|()| self.await_reply(id, &receiver, progress, cancel, deadline));
        lock(&self.routes).remove(&id);
        outcome
    }

    fn await_reply(
        &mut self,
        id: u64,
        receiver: &Receiver<WorkerEvent>,
        progress: &dyn Fn(&str, f64),
        cancel: &AtomicBool,
        deadline: Option<Instant>,
    ) -> Result<Value, BrowserError> {
        let mut cancel_sent = false;
        loop {
            match receiver.recv_timeout(POLL_INTERVAL) {
                Ok(WorkerEvent::Progress(stage, value)) => progress(&stage, value),
                Ok(WorkerEvent::Done(result)) => return Ok(result),
                Ok(WorkerEvent::Failed(error)) => return Err(error),
                Err(RecvTimeoutError::Disconnected) => return Err(stopped()),
                Err(RecvTimeoutError::Timeout) => {
                    if !self.is_alive() {
                        return Err(stopped());
                    }
                    if deadline.is_some_and(|deadline| Instant::now() >= deadline) {
                        return Err(BrowserError::new(
                            BrowserErrorCode::Timeout,
                            "The browser worker did not answer in time.",
                        ));
                    }
                    if !cancel_sent && cancel.load(Ordering::SeqCst) {
                        cancel_sent = true;
                        self.send_cancel(id)?;
                    }
                }
            }
        }
    }

    fn send_cancel(&mut self, target: u64) -> Result<(), BrowserError> {
        let id = self.take_id();
        self.send(&json!({ "id": id, "op": CANCEL_OP, "args": { "target": target } }))
    }

    fn send(&mut self, message: &Value) -> Result<(), BrowserError> {
        let line = format!("{message}\n");
        self.stdin
            .write_all(line.as_bytes())
            .and_then(|()| self.stdin.flush())
            .map_err(|_| stopped())
    }

    fn take_id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 1;
        id
    }

    fn wait_exit(&mut self) {
        let deadline = Instant::now() + EXIT_TIMEOUT;
        while Instant::now() < deadline {
            if !matches!(self.child.try_wait(), Ok(None)) {
                return;
            }
            thread::sleep(POLL_INTERVAL);
        }
    }
}

impl Drop for BrowserWorker {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            terminate(&mut self.child);
        }
        self.alive.store(false, Ordering::SeqCst);
    }
}

impl StdoutReader {
    fn run(mut self, stdout: ChildStdout) {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else {
                break;
            };
            self.dispatch(&line);
        }
        self.alive.store(false, Ordering::SeqCst);
        lock(&self.routes).clear();
    }

    fn dispatch(&mut self, line: &str) {
        let text = line.trim();
        if text.is_empty() {
            return;
        }
        match serde_json::from_str::<WorkerLine>(text) {
            Ok(message) => self.route(message),
            Err(_) => self.logger.info(LOG_TARGET, text),
        }
    }

    fn route(&mut self, message: WorkerLine) {
        match (message.id, message.event.as_str()) {
            (None, "ready") => {
                if let Some(ready) = self.ready.take() {
                    let _ = ready.send(());
                }
            }
            (None, "log") => self.log(&message),
            (Some(id), _) => self.deliver(id, message),
            (None, event) => {
                let text = format!("unexpected worker event: {event}");
                self.logger.log("WARN", LOG_TARGET, &text);
            }
        }
    }

    fn log(&self, message: &WorkerLine) {
        let level = message.level.to_ascii_uppercase();
        let level = if level.is_empty() { "INFO" } else { &level };
        self.logger.log(level, LOG_TARGET, &message.message);
    }

    fn deliver(&self, id: u64, message: WorkerLine) {
        let event = match message.event.as_str() {
            "progress" => WorkerEvent::Progress(message.stage, message.progress),
            "done" => WorkerEvent::Done(message.result),
            "error" => WorkerEvent::Failed(BrowserError::new(
                BrowserErrorCode::from_worker(&message.code),
                message.message,
            )),
            _ => return,
        };
        if let Some(sender) = lock(&self.routes).get(&id) {
            let _ = sender.send(event);
        }
    }
}

fn worker_command(launch: &WorkerLaunch) -> Command {
    let mut command = Command::new(&launch.node);
    command
        .arg(&launch.script)
        .arg("--profile")
        .arg(&launch.profile);
    if launch.show {
        command.arg("--show");
    }
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_window(&mut command);
    command
}

fn take_pipes(child: &mut Child) -> Option<(ChildStdin, ChildStdout, ChildStderr)> {
    Some((
        child.stdin.take()?,
        child.stdout.take()?,
        child.stderr.take()?,
    ))
}

fn forward_stderr(stderr: ChildStderr, logger: &Logger) {
    for line in BufReader::new(stderr).lines() {
        let Ok(line) = line else {
            break;
        };
        if !line.trim().is_empty() {
            logger.info(LOG_TARGET, line.trim_end());
        }
    }
}

fn stopped() -> BrowserError {
    BrowserError::worker_failed("The browser worker stopped unexpectedly.")
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
