use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineSubtask;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::RunMode;
use crate::features::pipeline::models::RunPhase;
use crate::features::pipeline::models::SubtaskRequest;
use crate::features::pipeline::models::TaskStatus;
use crate::features::workspace::repository::format_timestamp;
use chrono::Utc;
use std::collections::VecDeque;
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::PoisonError;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::sync::mpsc;
use std::sync::mpsc::Sender;
use std::thread;

pub type Slot<'a> = Box<dyn Send + 'a>;

pub type SubtaskResult<R> = Result<R, TaskOutcome>;

pub trait SubtaskHost: Send + Sync {
    fn save(&self, task_id: i64, subtasks: &[PipelineSubtask]);
    fn save_phase(&self, task_id: i64, phase: Option<RunPhase>);
    fn acquire(&self) -> Option<Slot<'_>>;
    fn max_workers(&self) -> usize;
}

pub struct SubtaskOutcome<R> {
    pub id: String,
    pub result: SubtaskResult<R>,
}

pub struct Subtasks<'a> {
    host: &'a dyn SubtaskHost,
    task_id: i64,
    mode: RunMode,
    cancel: &'a AtomicBool,
    items: Mutex<Vec<PipelineSubtask>>,
}

struct Batch<'a, T> {
    queue: Mutex<VecDeque<(usize, &'a str, &'a T)>>,
}

type Finished<R> = (usize, SubtaskResult<R>);

impl<'a> Subtasks<'a> {
    pub fn new(
        host: &'a dyn SubtaskHost,
        task: &PipelineTask,
        mode: Option<RunMode>,
        cancel: &'a AtomicBool,
    ) -> Self {
        Self {
            host,
            task_id: task.id,
            mode: mode.unwrap_or(RunMode::Sequential),
            cancel,
            items: Mutex::new(task.subtasks.clone()),
        }
    }

    pub fn plan(&self, requests: &[SubtaskRequest]) {
        let mut items = self.lock();
        *items = requests.iter().map(PipelineSubtask::queued).collect();
        self.host.save(self.task_id, &items);
    }

    pub fn step_phase(&self, phase: RunPhase) {
        self.host.save_phase(self.task_id, Some(phase));
    }

    pub fn phase(&self, id: &str, phase: RunPhase) {
        self.update(id, |subtask| subtask.phase = Some(phase));
    }

    pub fn attempt(&self, id: &str, attempt: u32) {
        self.update(id, |subtask| subtask.attempts = attempt);
    }

    pub fn enter(&self, id: &str) {
        if self.running_id().as_deref() != Some(id) {
            self.leave(&Ok(()));
            self.mark_running(id);
        }
        self.update(id, |subtask| subtask.attempts += 1);
    }

    pub fn leave(&self, result: &SubtaskResult<()>) {
        if let Some(id) = self.running_id() {
            self.mark_finished(&id, result);
        }
    }

    pub fn verified(&self, id: &str, checks: Vec<PipelineCheck>, attempts: u32) {
        self.update(id, |subtask| {
            subtask.checks = checks;
            subtask.attempts = attempts;
        });
    }

    pub fn checks(&self) -> Vec<Vec<PipelineCheck>> {
        self.lock()
            .iter()
            .map(|subtask| subtask.checks.clone())
            .collect()
    }

    pub fn run<T, R, F>(
        &self,
        items: &[(String, T)],
        work: F,
        progress: &dyn Fn(usize, usize),
    ) -> Vec<SubtaskOutcome<R>>
    where
        T: Sync,
        R: Send,
        F: Fn(&T) -> SubtaskResult<R> + Sync,
    {
        self.queue_all(items);
        let mut results: Vec<Option<SubtaskResult<R>>> = items.iter().map(|_| None).collect();
        match self.mode {
            RunMode::Sequential => self.run_sequential(items, &work, &mut results, progress),
            RunMode::Concurrent => self.run_concurrent(items, &work, &mut results, progress),
        }
        items
            .iter()
            .zip(results)
            .map(|((id, _), result)| SubtaskOutcome {
                id: id.clone(),
                result: result.unwrap_or(Err(TaskOutcome::Cancelled)),
            })
            .collect()
    }

    pub fn finish(&self) {
        let mut items = self.lock();
        let now = timestamp();
        let mut changed = false;
        for item in items.iter_mut().filter(|item| item.status.is_pending()) {
            item.status = TaskStatus::Cancelled;
            item.phase = None;
            item.finished_at = Some(now.clone());
            changed = true;
        }
        if changed {
            self.host.save(self.task_id, &items);
        }
    }

    fn run_sequential<T, R, F>(
        &self,
        items: &[(String, T)],
        work: &F,
        results: &mut [Option<SubtaskResult<R>>],
        progress: &dyn Fn(usize, usize),
    ) where
        F: Fn(&T) -> SubtaskResult<R>,
    {
        for (index, (id, item)) in items.iter().enumerate() {
            let result = if self.cancelled() {
                Err(TaskOutcome::Cancelled)
            } else {
                self.mark_running(id);
                work(item)
            };
            self.mark_finished(id, &result);
            results[index] = Some(result);
            progress(index + 1, items.len());
        }
    }

    fn run_concurrent<T, R, F>(
        &self,
        items: &[(String, T)],
        work: &F,
        results: &mut [Option<SubtaskResult<R>>],
        progress: &dyn Fn(usize, usize),
    ) where
        T: Sync,
        R: Send,
        F: Fn(&T) -> SubtaskResult<R> + Sync,
    {
        let batch = Batch {
            queue: Mutex::new(
                items
                    .iter()
                    .enumerate()
                    .map(|(index, (id, item))| (index, id.as_str(), item))
                    .collect(),
            ),
        };
        let workers = self.host.max_workers().clamp(1, items.len().max(1));
        let (sender, finished) = mpsc::channel::<Finished<R>>();
        thread::scope(|scope| {
            for _ in 0..workers {
                let sender = sender.clone();
                let batch = &batch;
                scope.spawn(move || self.work_queued(batch, work, &sender));
            }
            drop(sender);
            for (done, (index, result)) in finished.iter().enumerate() {
                results[index] = Some(result);
                progress(done + 1, items.len());
            }
        });
    }

    fn work_queued<T, R, F>(&self, batch: &Batch<T>, work: &F, finished: &Sender<Finished<R>>)
    where
        F: Fn(&T) -> SubtaskResult<R>,
    {
        loop {
            let slot = self.host.acquire();
            let Some((index, id, item)) = lock(&batch.queue).pop_front() else {
                break;
            };
            let result = match slot {
                Some(_) => {
                    self.mark_running(id);
                    work(item)
                }
                None => Err(TaskOutcome::Cancelled),
            };
            self.mark_finished(id, &result);
            if finished.send((index, result)).is_err() {
                break;
            }
        }
    }

    fn queue_all<T>(&self, items: &[(String, T)]) {
        let mut subtasks = self.lock();
        for (id, _) in items {
            match subtasks.iter_mut().find(|subtask| subtask.id == *id) {
                Some(subtask) => {
                    subtask.status = TaskStatus::Queued;
                    subtask.error.clear();
                    subtask.checks.clear();
                    subtask.attempts = 0;
                    subtask.finished_at = None;
                }
                None => subtasks.push(PipelineSubtask::queued(&SubtaskRequest {
                    id: id.clone(),
                    label: String::new(),
                })),
            }
        }
        self.host.save(self.task_id, &subtasks);
    }

    fn mark_running(&self, id: &str) {
        self.update(id, |subtask| {
            subtask.status = TaskStatus::Running;
            subtask.phase = Some(RunPhase::Generating);
            subtask.started_at = Some(timestamp());
        });
    }

    fn mark_finished<R>(&self, id: &str, result: &SubtaskResult<R>) {
        self.update(id, |subtask| {
            let (status, error) = match result {
                Ok(_) => (TaskStatus::Completed, String::new()),
                Err(TaskOutcome::Cancelled) => (TaskStatus::Cancelled, String::new()),
                Err(TaskOutcome::Failed(error)) => (TaskStatus::Failed, error.clone()),
            };
            subtask.status = status;
            subtask.phase = None;
            subtask.error = error;
            subtask.finished_at = Some(timestamp());
        });
    }

    fn update(&self, id: &str, change: impl FnOnce(&mut PipelineSubtask)) {
        let mut items = self.lock();
        if let Some(subtask) = items.iter_mut().find(|subtask| subtask.id == id) {
            change(subtask);
            self.host.save(self.task_id, &items);
        }
    }

    fn running_id(&self) -> Option<String> {
        self.lock()
            .iter()
            .find(|subtask| subtask.status == TaskStatus::Running)
            .map(|subtask| subtask.id.clone())
    }

    fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }

    fn lock(&self) -> MutexGuard<'_, Vec<PipelineSubtask>> {
        lock(&self.items)
    }
}

pub fn failures<R>(outcomes: &[SubtaskOutcome<R>]) -> Vec<(&str, &str)> {
    outcomes
        .iter()
        .filter_map(|outcome| match &outcome.result {
            Err(TaskOutcome::Failed(error)) => Some((outcome.id.as_str(), error.as_str())),
            _ => None,
        })
        .collect()
}

pub fn any_cancelled<R>(outcomes: &[SubtaskOutcome<R>]) -> bool {
    outcomes
        .iter()
        .any(|outcome| matches!(outcome.result, Err(TaskOutcome::Cancelled)))
}

fn timestamp() -> String {
    format_timestamp(Utc::now())
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
