use crate::features::pipeline::executor::PipelineLimits;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::workflow::host::WorkflowHost;
use crate::features::workflow::models::LogLevel;
use crate::features::workflow::models::Narration;
use crate::features::workflow::models::TaskPlan;
use crate::features::workflow::models::TaskScope;
use crate::features::workflow::models::WorkflowChapter;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::models::WorkflowStep;
use crate::features::workflow::rules::Engine;
use crate::features::workflow::rules::TaskKey;
use crate::features::workflow::rules::engine_limit;
use crate::features::workflow::rules::engines_of;
use serde_json::Value;
use std::collections::BTreeMap;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

const UNSUPPORTED_STEP: &str = "this step has no runner yet";
pub const SERIAL_CONCURRENCY: usize = 1;
const CANCELLED: &str = "cancelled";

#[derive(Debug, Clone)]
pub struct StepJob {
    pub run_id: i64,
    pub project_id: i64,
    pub task: TaskPlan,
    pub chapters: Vec<WorkflowChapter>,
    pub run_chapters: Vec<WorkflowChapter>,
    pub step: WorkflowStep,
    pub attempt: u32,
    pub beat_seconds: u32,
    pub narration: Narration,
    pub heading: bool,
    pub pause: bool,
    pub lookbook_kinds: Vec<LookbookKind>,
    pub feedback: Vec<WorkflowIssue>,
    pub output: Option<Value>,
}

impl StepJob {
    pub fn chapter(&self) -> &WorkflowChapter {
        &self.chapters[0]
    }
}

pub struct PlanContext<'a> {
    pub host: &'a dyn WorkflowHost,
    pub project_id: i64,
    pub step: WorkflowStep,
    pub chapters: &'a [WorkflowChapter],
    pub overwrite: bool,
    pub lookbook_kinds: &'a [LookbookKind],
}

#[derive(Debug, Clone, PartialEq)]
pub struct StepOutput {
    pub summary: String,
    pub reference: Value,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StepFailure {
    Cancelled,
    Failed(String),
    Skipped(String),
}

impl StepFailure {
    pub fn failed(message: impl Into<String>) -> Self {
        Self::Failed(message.into())
    }

    pub fn skipped(reason: impl Into<String>) -> Self {
        Self::Skipped(reason.into())
    }

    pub fn message(&self) -> &str {
        match self {
            Self::Cancelled => CANCELLED,
            Self::Failed(message) | Self::Skipped(message) => message,
        }
    }
}

pub fn chapter_plans(chapters: &[WorkflowChapter]) -> Vec<TaskPlan> {
    chapters
        .iter()
        .map(|chapter| TaskPlan {
            id: chapter.id.clone(),
            label: format!("Chương {}", chapter.seq),
            scope: TaskScope {
                chapter_ids: vec![chapter.id.clone()],
                entry_id: None,
                variant_ids: Vec::new(),
            },
        })
        .collect()
}

pub trait StepReporter: Send + Sync {
    fn progress(&self, value: u8, note: &str);
    fn log(&self, level: LogLevel, text: &str);
    fn pipeline(&self, pipeline_id: i64);
}

pub struct StepContext<'a> {
    pub host: &'a dyn WorkflowHost,
    pub job: &'a StepJob,
    pub cancel: &'a AtomicBool,
    pub reporter: &'a dyn StepReporter,
}

impl StepContext<'_> {
    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }

    pub fn check_cancel(&self) -> Result<(), StepFailure> {
        if self.is_cancelled() {
            Err(StepFailure::Cancelled)
        } else {
            Ok(())
        }
    }
}

pub type IdRemap = BTreeMap<String, String>;

pub trait StepRunner: Send + Sync {
    fn plan(&self, ctx: &PlanContext) -> Result<Vec<TaskPlan>, StepFailure> {
        Ok(chapter_plans(ctx.chapters))
    }

    fn concurrency(&self, parallel: usize) -> usize {
        parallel
    }

    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure>;

    fn commit(&self, _ctx: &StepContext, _output: &mut StepOutput) -> Result<IdRemap, StepFailure> {
        Ok(IdRemap::new())
    }
}

pub trait Verifier: Send + Sync {
    fn verify(&self, ctx: &StepContext, output: &StepOutput) -> Vec<WorkflowCheck>;
}

pub struct StepCatalog {
    runners: HashMap<WorkflowStep, Arc<dyn StepRunner>>,
    verifier: Arc<dyn Verifier>,
}

impl StepCatalog {
    pub fn new(verifier: Arc<dyn Verifier>) -> Self {
        Self {
            runners: HashMap::new(),
            verifier,
        }
    }

    pub fn with(mut self, step: WorkflowStep, runner: Arc<dyn StepRunner>) -> Self {
        self.runners.insert(step, runner);
        self
    }

    pub fn plan(&self, ctx: &PlanContext) -> Result<Vec<TaskPlan>, StepFailure> {
        match self.runners.get(&ctx.step) {
            Some(runner) => runner.plan(ctx),
            None => Err(StepFailure::failed(UNSUPPORTED_STEP)),
        }
    }

    pub fn concurrency(&self, step: WorkflowStep, parallel: usize) -> usize {
        self.runners
            .get(&step)
            .map_or(parallel, |runner| runner.concurrency(parallel))
    }

    pub fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        match self.runners.get(&ctx.job.step) {
            Some(runner) => runner.run(ctx),
            None => Err(StepFailure::failed(UNSUPPORTED_STEP)),
        }
    }

    pub fn commit(
        &self,
        ctx: &StepContext,
        output: &mut StepOutput,
    ) -> Result<IdRemap, StepFailure> {
        match self.runners.get(&ctx.job.step) {
            Some(runner) => runner.commit(ctx, output),
            None => Ok(IdRemap::new()),
        }
    }

    pub fn verify(&self, ctx: &StepContext, output: &StepOutput) -> Vec<WorkflowCheck> {
        self.verifier.verify(ctx, output)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct ActiveKey {
    pub dir: PathBuf,
    pub run_id: i64,
    pub step: WorkflowStep,
    pub task_id: String,
}

impl ActiveKey {
    pub fn task_key(&self) -> TaskKey {
        TaskKey {
            step: self.step,
            task_id: self.task_id.clone(),
        }
    }
}

#[derive(Default)]
pub struct Scheduler {
    gate: Mutex<()>,
    active: Mutex<HashMap<ActiveKey, Arc<AtomicBool>>>,
    resumed: Mutex<Vec<PathBuf>>,
}

impl Scheduler {
    pub fn gate(&self) -> MutexGuard<'_, ()> {
        lock(&self.gate)
    }

    pub fn has_slot(&self, step: WorkflowStep, concurrency: usize, parallel: usize) -> bool {
        let active = lock(&self.active);
        let lane = active.keys().filter(|key| key.step == step).count();
        lane < concurrency
            && engines_of(step)
                .iter()
                .all(|engine| engine_load(&active, *engine) < engine_limit(step, *engine, parallel))
    }

    pub fn claim(&self, key: ActiveKey) -> Arc<AtomicBool> {
        let cancel = Arc::new(AtomicBool::new(false));
        lock(&self.active).insert(key, cancel.clone());
        cancel
    }

    pub fn release(&self, key: &ActiveKey) {
        lock(&self.active).remove(key);
    }

    pub fn is_active(&self, key: &ActiveKey) -> bool {
        lock(&self.active).contains_key(key)
    }

    pub fn active_count(&self, dir: &PathBuf, run_id: i64) -> usize {
        lock(&self.active)
            .keys()
            .filter(|key| key.run_id == run_id && &key.dir == dir)
            .count()
    }

    pub fn cancel(&self, dir: &PathBuf, run_id: i64, task: Option<&TaskKey>) {
        lock(&self.active)
            .iter()
            .filter(|(key, _)| key.run_id == run_id && &key.dir == dir)
            .filter(|(key, _)| task.is_none_or(|task| key.task_key() == *task))
            .for_each(|(_, cancel)| cancel.store(true, Ordering::SeqCst));
    }

    pub fn first_visit(&self, dir: &PathBuf) -> bool {
        let mut resumed = lock(&self.resumed);
        if resumed.contains(dir) {
            return false;
        }
        resumed.push(dir.clone());
        true
    }
}

fn engine_load(active: &HashMap<ActiveKey, Arc<AtomicBool>>, engine: Engine) -> usize {
    active
        .keys()
        .filter(|key| engines_of(key.step).contains(&engine))
        .count()
}

pub fn parallel_tasks(host: &dyn WorkflowHost) -> usize {
    host.settings().load().map_or_else(
        |_| PipelineLimits::default().max_tasks,
        |settings| PipelineLimits::from(settings.general.pipelines).max_tasks,
    )
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}
