use crate::features::pipeline::models::LogLevel;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::TaskReport;
use chrono::DateTime;
use chrono::Local;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::PoisonError;
use std::sync::atomic::AtomicUsize;
use std::sync::atomic::Ordering;

pub const RUN_LOG_FILE: &str = "pipeline.log";

pub trait LogSink: Send + Sync {
    fn record(&self, task_id: Option<i64>, level: LogLevel, text: &str);
}

#[derive(Clone)]
pub struct RunLog {
    inner: Option<Arc<RunDir>>,
    sink: Option<Arc<dyn LogSink>>,
}

struct RunDir {
    dir: PathBuf,
    write: Mutex<()>,
}

pub struct TaskLog {
    run: RunLog,
    task_id: i64,
    scope: String,
    prefix: String,
    exchanges: AtomicUsize,
    report: Mutex<TaskReport>,
}

impl RunLog {
    pub fn none() -> Self {
        Self {
            inner: None,
            sink: None,
        }
    }

    pub fn with_sink(mut self, sink: Arc<dyn LogSink>) -> Self {
        self.sink = Some(sink);
        self
    }

    pub fn create(root: &Path, started: DateTime<Local>, kind: &str, pipeline_id: i64) -> Self {
        let name = format!(
            "{}-{}-{pipeline_id}",
            started.format("%Y%m%d-%H%M%S"),
            file_safe(kind)
        );
        let dir = root.join(name);
        match std::fs::create_dir_all(&dir) {
            Ok(()) => Self {
                inner: Some(Arc::new(RunDir {
                    dir,
                    write: Mutex::new(()),
                })),
                sink: None,
            },
            Err(error) => {
                eprintln!("cannot create pipeline log {}: {error}", dir.display());
                Self::none()
            }
        }
    }

    pub fn line(&self, scope: &str, message: &str) {
        self.entry(None, scope, LogLevel::Info, message);
    }

    pub fn level(&self, level: LogLevel, message: &str) {
        self.entry(None, "pipeline", level, message);
    }

    fn entry(&self, task_id: Option<i64>, scope: &str, level: LogLevel, message: &str) {
        if let Some(sink) = &self.sink {
            sink.record(task_id, level, message);
        }
        self.write(scope, level, message);
    }

    fn write(&self, scope: &str, level: LogLevel, message: &str) {
        let Some(run) = &self.inner else {
            return;
        };
        let _guard = run.write.lock().unwrap_or_else(PoisonError::into_inner);
        let line = format!(
            "{} {} [{scope}] {message}\n",
            Local::now().to_rfc3339(),
            level.as_str()
        );
        let written = OpenOptions::new()
            .create(true)
            .append(true)
            .open(run.dir.join(RUN_LOG_FILE))
            .and_then(|mut file| file.write_all(line.as_bytes()));
        if let Err(error) = written {
            eprintln!("cannot write pipeline log: {error}");
        }
    }

    pub fn attach(&self, name: &str, content: &str) -> Option<String> {
        let run = self.inner.as_ref()?;
        let _guard = run.write.lock().unwrap_or_else(PoisonError::into_inner);
        match std::fs::write(run.dir.join(name), content) {
            Ok(()) => Some(name.to_string()),
            Err(error) => {
                eprintln!("cannot write pipeline log file {name}: {error}");
                None
            }
        }
    }

    pub fn task(&self, task_id: i64, label: &str) -> TaskLog {
        TaskLog {
            run: self.clone(),
            task_id,
            scope: format!("task {task_id} {label}"),
            prefix: format!("t{task_id}-{}", file_safe(label)),
            exchanges: AtomicUsize::new(0),
            report: Mutex::new(TaskReport::default()),
        }
    }
}

impl TaskLog {
    pub fn line(&self, message: &str) {
        self.level(LogLevel::Info, message);
    }

    pub fn level(&self, level: LogLevel, message: &str) {
        self.run
            .entry(Some(self.task_id), &self.scope, level, message);
    }

    pub fn set_result(&self, summary: &str) {
        self.lock_report().result = summary.to_string();
    }

    pub fn set_checks(&self, checks: Vec<PipelineCheck>, attempts: u32) {
        let mut report = self.lock_report();
        report.checks = checks;
        report.attempts = attempts;
    }

    pub fn set_session(&self, session: &str) {
        self.lock_report().session = session.to_string();
    }

    pub fn report(&self) -> TaskReport {
        self.lock_report().clone()
    }

    fn lock_report(&self) -> std::sync::MutexGuard<'_, TaskReport> {
        self.report.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn next_exchange(&self) -> usize {
        self.exchanges.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn attach(&self, name: &str, content: &str) -> Option<String> {
        self.run.attach(&format!("{}-{name}", self.prefix), content)
    }
}

fn file_safe(text: &str) -> String {
    text.chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect()
}
