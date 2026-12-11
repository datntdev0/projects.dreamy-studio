use crate::features::pipeline::executor::PipelineLimits;
use crate::features::preproduction::scripting::chapters::ProjectChapter;
use crate::features::preproduction::scripting::chapters::project_chapters;
use crate::features::workflow::agent::forget_session;
use crate::features::workflow::agent::session_of;
use crate::features::workflow::host::WorkflowHost;
use crate::features::workflow::models::CheckLayer;
use crate::features::workflow::models::ControlAction;
use crate::features::workflow::models::ControlTarget;
use crate::features::workflow::models::LogLevel;
use crate::features::workflow::models::ReviewDecision;
use crate::features::workflow::models::RunStatus;
use crate::features::workflow::models::TaskPlan;
use crate::features::workflow::models::TaskState;
use crate::features::workflow::models::WorkflowChapter;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowEvent;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::models::WorkflowLogEntry;
use crate::features::workflow::models::WorkflowRun;
use crate::features::workflow::models::WorkflowSink;
use crate::features::workflow::models::WorkflowStartRequest;
use crate::features::workflow::models::WorkflowStep;
use crate::features::workflow::repository::NewRun;
use crate::features::workflow::repository::TaskRecord;
use crate::features::workflow::repository::WorkflowRepository;
use crate::features::workflow::rules::TaskKey;
use crate::features::workflow::rules::current_step;
use crate::features::workflow::rules::derive_status;
use crate::features::workflow::rules::ready_tasks;
use crate::features::workflow::rules::with_wait_reasons;
use crate::features::workflow::scheduler::ActiveKey;
use crate::features::workflow::scheduler::IdRemap;
use crate::features::workflow::scheduler::PlanContext;
use crate::features::workflow::scheduler::Scheduler;
use crate::features::workflow::scheduler::StepCatalog;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepJob;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepReporter;
use crate::features::workflow::scheduler::lock;
use crate::features::workflow::steps::script::BLOCK_TARGET_PREFIX;
use crate::features::workflow::verify::score::is_app_note;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::infra::storage::database::Database;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use chrono::SecondsFormat;
use chrono::Utc;
use serde_json::Value;
use serde_json::json;
use std::collections::HashSet;
use std::panic::AssertUnwindSafe;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;

const BEAT_RANGE: (u32, u32) = (4, 60);
const MAX_ATTEMPTS: u32 = 5;
const REVIEW_LIMIT: usize = 3;
const NO_WORKSPACE: &str = "no workspace is open";
const USER_FEEDBACK: &str = "user";
const PANICKED: &str = "the step stopped unexpectedly";

enum Outcome {
    Cancelled,
    Failed(String),
    Skipped(String),
    Verified(StepOutput, Vec<WorkflowCheck>),
}

struct Inner {
    host: Arc<dyn WorkflowHost>,
    catalog: StepCatalog,
    scheduler: Scheduler,
    sinks: Mutex<Vec<Arc<dyn WorkflowSink>>>,
}

#[derive(Clone)]
pub struct WorkflowService {
    inner: Arc<Inner>,
}

impl WorkflowService {
    pub fn new(host: Arc<dyn WorkflowHost>, catalog: StepCatalog) -> Self {
        Self {
            inner: Arc::new(Inner {
                host,
                catalog,
                scheduler: Scheduler::default(),
                sinks: Mutex::new(Vec::new()),
            }),
        }
    }

    pub fn subscribe(&self, sink: Arc<dyn WorkflowSink>) {
        lock(&self.inner.sinks).push(sink);
    }

    pub fn open(&self) -> AppResult<WorkflowWorkspace> {
        let dir = self
            .inner
            .host
            .workspace_dir()
            .ok_or_else(|| AppError::invalid(NO_WORKSPACE))?;
        Ok(WorkflowWorkspace {
            dir,
            service: self.clone(),
        })
    }

    fn publish(&self, run: &WorkflowRun) {
        let mut sinks = lock(&self.inner.sinks);
        sinks.retain(|sink| sink.deliver(WorkflowEvent::RunUpdated { run: run.clone() }));
    }
}

#[derive(Clone)]
pub struct WorkflowWorkspace {
    dir: PathBuf,
    service: WorkflowService,
}

impl WorkflowWorkspace {
    pub fn list(&self) -> AppResult<Vec<WorkflowRun>> {
        if self.scheduler().first_visit(&self.dir) {
            self.resume()?;
        }
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        let mut runs = Vec::new();
        for id in repo.run_ids()? {
            if let Some(run) = repo.load(id)? {
                runs.push(with_wait_reasons(run));
            }
        }
        Ok(runs)
    }

    pub fn clear_history(&self) -> AppResult<usize> {
        let _gate = self.scheduler().gate();
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        let outputs = repo.finished_outputs()?;
        let removed = repo.clear_history()?;
        outputs
            .iter()
            .filter_map(|output| session_of(Some(output)))
            .for_each(|session| self.forget(session));
        Ok(removed)
    }

    pub fn start(&self, request: WorkflowStartRequest) -> AppResult<WorkflowRun> {
        let request = normalized(request)?;
        let chapters = self.chapters_of(&request)?;
        let now = now_text();
        let run_id = {
            let _gate = self.scheduler().gate();
            let db = self.database()?;
            let repo = WorkflowRepository::new(db.connection());
            let run_id = repo.insert_run(&NewRun {
                project_id: request.project_id,
                template: request.template,
                mode: request.mode,
                overwrite: request.overwrite,
                max_attempts: request.max_attempts,
                beat_seconds: request.beat_seconds,
                narration: request.narration,
                heading: request.heading,
                pause: request.pause,
                lookbook_kinds: &request.lookbook_kinds,
                steps: &request.steps,
                gates: &request.gates,
                chapters: &chapters,
                now: &now,
            })?;
            let text = format!(
                "bắt đầu {} chương, {} bước",
                chapters.len(),
                request.steps.len()
            );
            log(&repo, run_id, LogLevel::Info, &text)?;
            run_id
        };
        self.tick(run_id);
        self.snapshot(run_id)
    }

    pub fn control(
        &self,
        run_id: i64,
        action: ControlAction,
        target: ControlTarget,
    ) -> AppResult<WorkflowRun> {
        {
            let _gate = self.scheduler().gate();
            let db = self.database()?;
            let repo = WorkflowRepository::new(db.connection());
            let run = require_run(&repo, run_id)?;
            self.apply_control(&repo, &run, action, &target)?;
            self.refresh(&repo, run_id)?;
        }
        self.tick(run_id);
        self.snapshot(run_id)
    }

    pub fn resolve(
        &self,
        run_id: i64,
        review_id: i64,
        decision: ReviewDecision,
    ) -> AppResult<WorkflowRun> {
        {
            let _gate = self.scheduler().gate();
            let db = self.database()?;
            let repo = WorkflowRepository::new(db.connection());
            let review = repo
                .open_review(run_id, review_id)?
                .ok_or_else(|| AppError::not_found(format!("review {review_id} is closed")))?;
            let mut task = require_task(&repo, run_id, review.step, &review.task_id)?;
            let now = now_text();
            match decision {
                ReviewDecision::Approve => {
                    task.state = TaskState::Done;
                    task.progress = 100;
                    save_deliverable(&repo, run_id, &task, &now)?;
                    log_task(&repo, run_id, &task, LogLevel::Ok, "đã duyệt và lưu")?;
                }
                ReviewDecision::Regenerate => {
                    let issues = review_feedback(&review.checks);
                    restart(&repo, run_id, &mut task, issues)?;
                    log_task(&repo, run_id, &task, LogLevel::Info, "làm lại theo góp ý")?;
                }
            }
            repo.close_review(review_id, decision, &now)?;
            repo.save_task(run_id, &task, &now)?;
            self.refresh(&repo, run_id)?;
        }
        self.tick(run_id);
        self.snapshot(run_id)
    }

    fn apply_control(
        &self,
        repo: &WorkflowRepository,
        run: &WorkflowRun,
        action: ControlAction,
        target: &ControlTarget,
    ) -> AppResult<()> {
        let now = now_text();
        match action {
            ControlAction::Pause => {
                repo.save_run(run.id, RunStatus::Paused, &now)?;
                self.scheduler().cancel(&self.dir, run.id, None);
            }
            ControlAction::Cancel => {
                repo.save_run(run.id, RunStatus::Cancelled, &now)?;
                self.scheduler().cancel(&self.dir, run.id, None);
            }
            ControlAction::Resume => repo.save_run(run.id, RunStatus::Running, &now)?,
            ControlAction::Retry => {
                for mut task in repo.tasks(run.id)? {
                    if task.state == TaskState::Failed {
                        restart(repo, run.id, &mut task, Vec::new())?;
                        repo.save_task(run.id, &task, &now)?;
                    }
                }
                repo.save_run(run.id, RunStatus::Running, &now)?;
            }
            ControlAction::Skip | ControlAction::Rerun => {
                self.reset_task(repo, run, action, target, &now)?;
            }
        }
        log(repo, run.id, LogLevel::Info, &control_text(action, target))
    }

    fn reset_task(
        &self,
        repo: &WorkflowRepository,
        run: &WorkflowRun,
        action: ControlAction,
        target: &ControlTarget,
        now: &str,
    ) -> AppResult<()> {
        let (step, task_id) = require_target(target)?;
        let mut task = require_task(repo, run.id, step, task_id)?;
        if task.state.is_active() {
            return Err(AppError::invalid("the task is running"));
        }
        close_open_review(repo, run.id, &task, now)?;
        if action == ControlAction::Skip {
            task.state = TaskState::Skipped;
        } else {
            let comments = run
                .task(step, task_id)
                .map_or_else(Vec::new, |task| comments_of(&task.checks));
            restart(repo, run.id, &mut task, comments)?;
        }
        repo.save_task(run.id, &task, now)?;
        if action == ControlAction::Rerun {
            self.reset_downstream(repo, run, &task, now)?;
        }
        if matches!(run.status, RunStatus::Completed | RunStatus::Failed) {
            repo.save_run(run.id, RunStatus::Running, now)?;
        }
        Ok(())
    }

    fn reset_downstream(
        &self,
        repo: &WorkflowRepository,
        run: &WorkflowRun,
        origin: &TaskRecord,
        now: &str,
    ) -> AppResult<()> {
        let downstream: Vec<TaskRecord> = repo
            .tasks(run.id)?
            .into_iter()
            .filter(|task| is_downstream(run, origin, task))
            .collect();
        for mut task in downstream.iter().cloned() {
            if task.state.is_active() {
                let key = TaskKey {
                    step: task.step,
                    task_id: task.id.clone(),
                };
                self.scheduler().cancel(&self.dir, run.id, Some(&key));
                continue;
            }
            close_open_review(repo, run.id, &task, now)?;
            restart(repo, run.id, &mut task, Vec::new())?;
            repo.save_task(run.id, &task, now)?;
        }
        if downstream.is_empty() {
            return Ok(());
        }
        let text = format!(
            "đặt lại {} task ở các bước sau do chạy lại {}",
            downstream.len(),
            origin.label
        );
        log_step(repo, run.id, LogLevel::Info, origin.step, &text)
    }

    fn resume(&self) -> AppResult<()> {
        let run_ids = {
            let _gate = self.scheduler().gate();
            let db = self.database()?;
            let repo = WorkflowRepository::new(db.connection());
            let mut open = Vec::new();
            for run_id in repo.run_ids()? {
                let Some(run) = repo.load(run_id)? else {
                    continue;
                };
                if run.status.is_open() {
                    self.requeue_interrupted(&repo, run_id)?;
                    open.push(run_id);
                }
            }
            open
        };
        run_ids.into_iter().for_each(|run_id| self.tick(run_id));
        Ok(())
    }

    fn requeue_interrupted(&self, repo: &WorkflowRepository, run_id: i64) -> AppResult<()> {
        let now = now_text();
        for mut task in repo.tasks(run_id)? {
            let key = self.active_key(run_id, task.step, &task.id);
            if task.state.is_active() && !self.scheduler().is_active(&key) {
                interrupt(&mut task);
                repo.save_task(run_id, &task, &now)?;
            }
        }
        Ok(())
    }

    fn tick(&self, run_id: i64) {
        if let Err(error) = self.try_tick(run_id) {
            let _ = self.write_log(run_id, LogLevel::Err, None, &error.detail);
        }
    }

    fn try_tick(&self, run_id: i64) -> AppResult<()> {
        let _gate = self.scheduler().gate();
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        let run = self.plan_ahead(&repo, run_id)?;
        if matches!(run.status, RunStatus::Running | RunStatus::Review) {
            self.launch_ready(&repo, &run)?;
        }
        self.refresh(&repo, run_id)
    }

    fn plan_ahead(&self, repo: &WorkflowRepository, run_id: i64) -> AppResult<WorkflowRun> {
        loop {
            let run = require_run(repo, run_id)?;
            if !matches!(run.status, RunStatus::Running | RunStatus::Review) {
                return Ok(run);
            }
            match current_step(&run) {
                Some(step) if !run.is_planned(step) => self.plan_step(repo, &run, step)?,
                _ => return Ok(run),
            }
        }
    }

    fn plan_step(
        &self,
        repo: &WorkflowRepository,
        run: &WorkflowRun,
        step: WorkflowStep,
    ) -> AppResult<()> {
        let host = self.service.inner.host.clone();
        let ctx = PlanContext {
            host: host.as_ref(),
            project_id: run.project_id,
            step,
            chapters: &run.chapters,
            overwrite: run.overwrite,
            lookbook_kinds: &run.lookbook_kinds,
        };
        let planned = self
            .service
            .inner
            .catalog
            .plan(&ctx)
            .and_then(|plans| validated(run, plans));
        match planned {
            Ok(plans) => {
                repo.save_plan(run.id, step, &plans, &now_text())?;
                let text = format!("đã lập kế hoạch: {} task", plans.len());
                log_step(repo, run.id, LogLevel::Info, step, &text)
            }
            Err(StepFailure::Skipped(reason)) => {
                repo.save_plan(run.id, step, &[], &now_text())?;
                log_step(repo, run.id, LogLevel::Warn, step, &reason)
            }
            Err(failure) => {
                let text = format!("không lập được kế hoạch: {}", failure.message());
                log_step(repo, run.id, LogLevel::Err, step, &text)?;
                repo.save_run(run.id, RunStatus::Failed, &now_text())?;
                Ok(())
            }
        }
    }

    fn launch_ready(&self, repo: &WorkflowRepository, run: &WorkflowRun) -> AppResult<()> {
        let Some(step) = current_step(run) else {
            return Ok(());
        };
        let parallel = self.parallel_tasks();
        let concurrency = self.service.inner.catalog.concurrency(step, parallel);
        for task in ready_tasks(run) {
            if !self.scheduler().has_slot(step, concurrency, parallel) {
                break;
            }
            self.launch(repo, run, &TaskKey::of(task))?;
        }
        Ok(())
    }

    fn parallel_tasks(&self) -> usize {
        let settings = self.service.inner.host.settings().load();
        settings.map_or_else(
            |_| PipelineLimits::default().max_tasks,
            |settings| PipelineLimits::from(settings.general.pipelines).max_tasks,
        )
    }

    fn forget(&self, session: &str) {
        forget_session(self.service.inner.host.settings(), session);
    }

    fn forget_replaced(&self, previous: Option<&str>, task: &TaskRecord) {
        let current = session_of(task.output.as_ref());
        if let Some(session) = previous.filter(|session| current != Some(*session)) {
            self.forget(session);
        }
    }

    fn launch(&self, repo: &WorkflowRepository, run: &WorkflowRun, key: &TaskKey) -> AppResult<()> {
        let mut task = require_task(repo, run.id, key.step, &key.task_id)?;
        let chapters = run
            .scope_chapters(&task.scope)
            .filter(|chapters| !chapters.is_empty())
            .ok_or_else(|| AppError::not_found("task chapters are not in the run"))?;
        task.state = TaskState::Running;
        task.attempts += 1;
        task.progress = 0;
        task.note.clear();
        task.pipeline_id = None;
        repo.save_task(run.id, &task, &now_text())?;
        let text = format!("bắt đầu, lần {}", task.attempts);
        log_task(repo, run.id, &task, LogLevel::Info, &text)?;
        let job = StepJob {
            run_id: run.id,
            project_id: run.project_id,
            task: TaskPlan {
                id: task.id.clone(),
                label: task.label.clone(),
                scope: task.scope.clone(),
            },
            chapters,
            run_chapters: run.chapters.clone(),
            step: task.step,
            attempt: task.attempts,
            beat_seconds: run.beat_seconds,
            narration: run.narration,
            heading: run.heading,
            pause: run.pause,
            lookbook_kinds: run.lookbook_kinds.clone(),
            feedback: task.feedback.clone(),
            output: task.output.clone(),
        };
        let active = self.active_key(run.id, key.step, &key.task_id);
        let cancel = self.scheduler().claim(active.clone());
        let workspace = self.clone();
        std::thread::spawn(move || workspace.execute(job, active, cancel));
        Ok(())
    }

    fn execute(self, job: StepJob, key: ActiveKey, cancel: Arc<AtomicBool>) {
        let reporter = TaskReporter {
            workspace: self.clone(),
            run_id: job.run_id,
            task: key.task_key(),
        };
        let host = self.service.inner.host.clone();
        let ctx = StepContext {
            host: host.as_ref(),
            job: &job,
            cancel: &cancel,
            reporter: &reporter,
        };
        let outcome = std::panic::catch_unwind(AssertUnwindSafe(|| self.perform(&ctx, &reporter)))
            .unwrap_or_else(|_| Outcome::Failed(PANICKED.to_string()));
        if let Err(error) = self.finish(&job, outcome) {
            let _ = self.write_log(
                job.run_id,
                LogLevel::Err,
                Some(&key.task_key()),
                &error.detail,
            );
        }
        self.scheduler().release(&key);
        self.tick(job.run_id);
    }

    fn perform(&self, ctx: &StepContext, reporter: &TaskReporter) -> Outcome {
        let catalog = &self.service.inner.catalog;
        match catalog.run(ctx) {
            Err(failure) => failed_outcome(failure),
            Ok(output) => {
                reporter.verifying();
                let checks = catalog.verify(ctx, &output);
                self.committed(ctx, output, checks)
            }
        }
    }

    fn committed(
        &self,
        ctx: &StepContext,
        mut output: StepOutput,
        mut checks: Vec<WorkflowCheck>,
    ) -> Outcome {
        match self.commit_due(ctx.job, &checks) {
            Ok(false) => return Outcome::Verified(output, checks),
            Ok(true) => {}
            Err(error) => return Outcome::Failed(error.detail),
        }
        match self.service.inner.catalog.commit(ctx, &mut output) {
            Ok(remap) => {
                remap_block_targets(&mut checks, &remap);
                Outcome::Verified(output, checks)
            }
            Err(failure) => failed_outcome(failure),
        }
    }

    fn commit_due(&self, job: &StepJob, checks: &[WorkflowCheck]) -> AppResult<bool> {
        let _gate = self.scheduler().gate();
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        let run = require_run(&repo, job.run_id)?;
        let task = require_task(&repo, job.run_id, job.step, &job.task.id)?;
        Ok(settlement(&run, &task, checks) != Settlement::Retry)
    }

    fn finish(&self, job: &StepJob, outcome: Outcome) -> AppResult<()> {
        let _gate = self.scheduler().gate();
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        let run = require_run(&repo, job.run_id)?;
        let mut task = require_task(&repo, job.run_id, job.step, &job.task.id)?;
        let now = now_text();
        match outcome {
            Outcome::Cancelled => {
                interrupt(&mut task);
                log_task(&repo, run.id, &task, LogLevel::Warn, "đã dừng giữa chừng")?;
            }
            Outcome::Failed(message) => {
                task.state = TaskState::Failed;
                task.note.clone_from(&message);
                log_task(&repo, run.id, &task, LogLevel::Err, &message)?;
            }
            Outcome::Skipped(reason) => {
                task.state = TaskState::Skipped;
                task.progress = 0;
                task.note.clone_from(&reason);
                log_task(&repo, run.id, &task, LogLevel::Warn, &reason)?;
            }
            Outcome::Verified(output, checks) => {
                repo.insert_checks(run.id, task.step, &task.id, job.attempt, &checks, &now)?;
                if !checks.is_empty() {
                    log_task(&repo, run.id, &task, LogLevel::Check, &check_text(&checks))?;
                }
                let previous = session_of(task.output.as_ref()).map(String::from);
                settle(&repo, &run, &mut task, output, &checks, &now)?;
                self.forget_replaced(previous.as_deref(), &task);
            }
        }
        repo.save_task(run.id, &task, &now)?;
        self.refresh(&repo, run.id)
    }

    fn refresh(&self, repo: &WorkflowRepository, run_id: i64) -> AppResult<()> {
        let run = require_run(repo, run_id)?;
        let status = derive_status(&run, self.scheduler().active_count(&self.dir, run_id));
        if status != run.status {
            repo.save_run(run_id, status, &now_text())?;
        }
        self.publish(repo, run_id)
    }

    fn publish(&self, repo: &WorkflowRepository, run_id: i64) -> AppResult<()> {
        let run = require_run(repo, run_id)?;
        self.service.publish(&with_wait_reasons(run));
        Ok(())
    }

    fn update_task(&self, run_id: i64, key: &TaskKey, change: &dyn Fn(&mut TaskRecord)) {
        let _ = self.try_update_task(run_id, key, change);
    }

    fn try_update_task(
        &self,
        run_id: i64,
        key: &TaskKey,
        change: &dyn Fn(&mut TaskRecord),
    ) -> AppResult<()> {
        let _gate = self.scheduler().gate();
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        let mut task = require_task(&repo, run_id, key.step, &key.task_id)?;
        change(&mut task);
        repo.save_task(run_id, &task, &now_text())?;
        self.publish(&repo, run_id)
    }

    fn write_log(
        &self,
        run_id: i64,
        level: LogLevel,
        task: Option<&TaskKey>,
        text: &str,
    ) -> AppResult<()> {
        let _gate = self.scheduler().gate();
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        append_entry(
            &repo,
            run_id,
            level,
            task.map(|task| task.step),
            task.map(|task| task.task_id.clone()),
            text,
        )?;
        self.publish(&repo, run_id)
    }

    fn snapshot(&self, run_id: i64) -> AppResult<WorkflowRun> {
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        Ok(with_wait_reasons(require_run(&repo, run_id)?))
    }

    fn chapters_of(&self, request: &WorkflowStartRequest) -> AppResult<Vec<WorkflowChapter>> {
        let projects = self.service.inner.host.projects()?;
        let root = projects.dir().to_path_buf();
        let available = projects.with_project(request.project_id, |project, _| {
            project_chapters(&root, project)
        })?;
        request
            .chapter_ids
            .iter()
            .map(|id| run_chapter(&available, id))
            .collect()
    }

    fn active_key(&self, run_id: i64, step: WorkflowStep, task_id: &str) -> ActiveKey {
        ActiveKey {
            dir: self.dir.clone(),
            run_id,
            step,
            task_id: task_id.to_string(),
        }
    }

    fn scheduler(&self) -> &Scheduler {
        &self.service.inner.scheduler
    }

    fn database(&self) -> AppResult<Database> {
        Ok(Database::open_read_write(
            &self.dir.join(WORKSPACE_DB_FILE),
        )?)
    }
}

struct TaskReporter {
    workspace: WorkflowWorkspace,
    run_id: i64,
    task: TaskKey,
}

impl TaskReporter {
    fn verifying(&self) {
        self.workspace
            .update_task(self.run_id, &self.task, &mark_verifying);
    }
}

impl StepReporter for TaskReporter {
    fn progress(&self, value: u8, note: &str) {
        let note = note.to_string();
        self.workspace
            .update_task(self.run_id, &self.task, &|task| {
                task.progress = value.min(100);
                task.note.clone_from(&note);
            });
    }

    fn log(&self, level: LogLevel, text: &str) {
        let _ = self
            .workspace
            .write_log(self.run_id, level, Some(&self.task), text);
    }

    fn pipeline(&self, pipeline_id: i64) {
        self.workspace
            .update_task(self.run_id, &self.task, &|task| {
                task.pipeline_id = Some(pipeline_id);
            });
    }
}

fn mark_verifying(task: &mut TaskRecord) {
    task.state = TaskState::Verifying;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Settlement {
    Checkpoint,
    Done,
    Retry,
    Exhausted,
}

fn settlement(run: &WorkflowRun, task: &TaskRecord, checks: &[WorkflowCheck]) -> Settlement {
    let passed = checks.iter().all(|check| check.pass);
    if passed && run.is_gate(task.step) {
        Settlement::Checkpoint
    } else if passed {
        Settlement::Done
    } else if task.attempts <= run.max_attempts {
        Settlement::Retry
    } else {
        Settlement::Exhausted
    }
}

fn failed_outcome(failure: StepFailure) -> Outcome {
    match failure {
        StepFailure::Cancelled => Outcome::Cancelled,
        StepFailure::Failed(message) => Outcome::Failed(message),
        StepFailure::Skipped(reason) => Outcome::Skipped(reason),
    }
}

fn remap_block_targets(checks: &mut [WorkflowCheck], remap: &IdRemap) {
    checks
        .iter_mut()
        .flat_map(|check| check.issues.iter_mut())
        .for_each(|issue| {
            let real = issue
                .target
                .as_deref()
                .and_then(|target| target.strip_prefix(BLOCK_TARGET_PREFIX))
                .and_then(|id| remap.get(id));
            if let Some(real) = real {
                issue.target = Some(format!("{BLOCK_TARGET_PREFIX}{real}"));
            }
        });
}

fn settle(
    repo: &WorkflowRepository,
    run: &WorkflowRun,
    task: &mut TaskRecord,
    output: StepOutput,
    checks: &[WorkflowCheck],
    now: &str,
) -> AppResult<()> {
    let settlement = settlement(run, task, checks);
    let summary = output.summary.clone();
    task.output = Some(json!({ "summary": output.summary, "reference": output.reference }));
    task.progress = 100;
    match settlement {
        Settlement::Checkpoint => {
            task.state = TaskState::Review;
            task.note.clone_from(&summary);
            repo.insert_review(run.id, task.step, &task.id, &summary, checks, now)?;
            log_task(repo, run.id, task, LogLevel::Info, "chờ duyệt checkpoint")
        }
        Settlement::Done => {
            task.state = TaskState::Done;
            task.note.clone_from(&summary);
            task.feedback.clear();
            save_deliverable(repo, run.id, task, now)?;
            let text = format!("đã lưu: {summary}");
            log_task(repo, run.id, task, LogLevel::Ok, &text)
        }
        Settlement::Retry => {
            requeue(task, failed_issues(checks), false);
            task.progress = 0;
            let text = format!("verify chưa đạt, chạy lại lần {}", task.attempts + 1);
            log_task(repo, run.id, task, LogLevel::Warn, &text)
        }
        Settlement::Exhausted => {
            task.state = TaskState::Review;
            task.note = format!("verify chưa đạt sau {} lần", task.attempts);
            let text = format!("{} · {summary}", task.note);
            repo.insert_review(run.id, task.step, &task.id, &text, checks, now)?;
            log_task(repo, run.id, task, LogLevel::Warn, &task.note.clone())
        }
    }
}

fn save_deliverable(
    repo: &WorkflowRepository,
    run_id: i64,
    task: &TaskRecord,
    now: &str,
) -> AppResult<()> {
    let output = task.output.clone().unwrap_or(Value::Null);
    let summary = output
        .get("summary")
        .and_then(Value::as_str)
        .unwrap_or(&task.note)
        .to_string();
    let reference = output.get("reference").cloned().unwrap_or(Value::Null);
    repo.insert_deliverable(run_id, task.step, &task.id, &summary, &reference, now)?;
    Ok(())
}

fn restart(
    repo: &WorkflowRepository,
    run_id: i64,
    task: &mut TaskRecord,
    feedback: Vec<WorkflowIssue>,
) -> AppResult<()> {
    repo.delete_checks(run_id, task.step, &task.id)?;
    requeue(task, feedback, true);
    Ok(())
}

fn requeue(task: &mut TaskRecord, feedback: Vec<WorkflowIssue>, reset: bool) {
    task.state = TaskState::Queued;
    task.progress = 0;
    task.note.clear();
    task.feedback = feedback;
    if reset {
        task.attempts = 0;
        task.output = session_of(task.output.as_ref())
            .map(|session| json!({ "reference": { "session": session } }));
    }
}

fn interrupt(task: &mut TaskRecord) {
    task.state = TaskState::Queued;
    task.attempts = task.attempts.saturating_sub(1);
    task.progress = 0;
}

fn close_open_review(
    repo: &WorkflowRepository,
    run_id: i64,
    task: &TaskRecord,
    now: &str,
) -> AppResult<()> {
    if let Some(review) = repo.open_review_of(run_id, task.step, &task.id)? {
        repo.close_review(review.id, ReviewDecision::Regenerate, now)?;
    }
    Ok(())
}

fn is_downstream(run: &WorkflowRun, origin: &TaskRecord, task: &TaskRecord) -> bool {
    let position = |step: WorkflowStep| run.steps.iter().position(|candidate| *candidate == step);
    position(task.step) > position(origin.step)
        && task.state != TaskState::Queued
        && task
            .scope
            .chapter_ids
            .iter()
            .any(|id| origin.scope.chapter_ids.contains(id))
}

fn failed_issues(checks: &[WorkflowCheck]) -> Vec<WorkflowIssue> {
    checks
        .iter()
        .filter(|check| !check.pass)
        .flat_map(|check| check.issues.iter().cloned())
        .collect()
}

fn comments_of(checks: &[WorkflowCheck]) -> Vec<WorkflowIssue> {
    checks
        .iter()
        .flat_map(|check| check.issues.iter())
        .filter(|issue| !is_app_note(&issue.code))
        .cloned()
        .collect()
}

fn review_feedback(checks: &[WorkflowCheck]) -> Vec<WorkflowIssue> {
    let issues = comments_of(checks);
    if issues.is_empty() {
        vec![WorkflowIssue::new(
            USER_FEEDBACK,
            "người dùng yêu cầu làm lại",
            None,
        )]
    } else {
        issues
    }
}

fn check_text(checks: &[WorkflowCheck]) -> String {
    let parts: Vec<String> = checks.iter().map(check_part).collect();
    let first = checks
        .iter()
        .filter(|check| !check.pass)
        .flat_map(|check| check.issues.iter())
        .take(REVIEW_LIMIT)
        .map(|issue| issue.message.clone())
        .collect::<Vec<String>>();
    if first.is_empty() {
        parts.join(" · ")
    } else {
        format!("{}: {}", parts.join(" · "), first.join("; "))
    }
}

fn check_part(check: &WorkflowCheck) -> String {
    let mark = if check.pass { "✓" } else { "✗" };
    let layer = match check.layer {
        CheckLayer::Code => "code",
        CheckLayer::Llm => "llm",
        CheckLayer::Vision => "vision",
    };
    match check.score {
        Some(score) => format!("{layer} {mark} {score:.2}"),
        None => format!("{layer} {mark}"),
    }
}

fn control_text(action: ControlAction, target: &ControlTarget) -> String {
    let mut text = format!("điều khiển: {}", action.as_str());
    if let Some(step) = target.step {
        text.push_str(&format!(" bước {}", step.as_str()));
    }
    if let Some(task_id) = &target.task_id {
        text.push_str(&format!(" task {task_id}"));
    }
    text
}

fn append_entry(
    repo: &WorkflowRepository,
    run_id: i64,
    level: LogLevel,
    step: Option<WorkflowStep>,
    task_id: Option<String>,
    text: &str,
) -> AppResult<()> {
    repo.append_log(
        run_id,
        &WorkflowLogEntry {
            time: now_text(),
            level,
            step,
            task_id,
            text: text.to_string(),
        },
    )?;
    Ok(())
}

fn log(repo: &WorkflowRepository, run_id: i64, level: LogLevel, text: &str) -> AppResult<()> {
    append_entry(repo, run_id, level, None, None, text)
}

fn log_step(
    repo: &WorkflowRepository,
    run_id: i64,
    level: LogLevel,
    step: WorkflowStep,
    text: &str,
) -> AppResult<()> {
    append_entry(repo, run_id, level, Some(step), None, text)
}

fn log_task(
    repo: &WorkflowRepository,
    run_id: i64,
    task: &TaskRecord,
    level: LogLevel,
    text: &str,
) -> AppResult<()> {
    append_entry(
        repo,
        run_id,
        level,
        Some(task.step),
        Some(task.id.clone()),
        text,
    )
}

fn require_run(repo: &WorkflowRepository, run_id: i64) -> AppResult<WorkflowRun> {
    repo.load(run_id)?
        .ok_or_else(|| AppError::not_found(format!("workflow run {run_id} does not exist")))
}

fn require_task(
    repo: &WorkflowRepository,
    run_id: i64,
    step: WorkflowStep,
    task_id: &str,
) -> AppResult<TaskRecord> {
    repo.task(run_id, step, task_id)?.ok_or_else(|| {
        AppError::not_found(format!("task {}/{task_id} does not exist", step.as_str()))
    })
}

fn require_target(target: &ControlTarget) -> AppResult<(WorkflowStep, &str)> {
    let step = target
        .step
        .ok_or_else(|| AppError::invalid("this action needs a step"))?;
    let task_id = target
        .task_id
        .as_deref()
        .ok_or_else(|| AppError::invalid("this action needs a task"))?;
    Ok((step, task_id))
}

fn validated(run: &WorkflowRun, plans: Vec<TaskPlan>) -> Result<Vec<TaskPlan>, StepFailure> {
    let mut seen = HashSet::new();
    for plan in &plans {
        if !seen.insert(plan.id.as_str()) {
            return Err(StepFailure::failed(format!("task {} bị trùng", plan.id)));
        }
        let covered =
            !plan.scope.chapter_ids.is_empty() && run.scope_chapters(&plan.scope).is_some();
        if !covered {
            return Err(StepFailure::failed(format!(
                "task {} không thuộc chương nào của run",
                plan.id
            )));
        }
    }
    Ok(plans)
}

fn run_chapter(available: &[ProjectChapter], id: &str) -> AppResult<WorkflowChapter> {
    available
        .iter()
        .find(|chapter| chapter.id == id)
        .map(|chapter| WorkflowChapter {
            id: chapter.id.clone(),
            seq: chapter.seq,
            title: chapter.title.clone(),
        })
        .ok_or_else(|| AppError::not_found(format!("chapter {id} is not in the project")))
}

fn normalized(mut request: WorkflowStartRequest) -> AppResult<WorkflowStartRequest> {
    request.steps.sort();
    request.steps.dedup();
    request.gates.retain(|gate| request.steps.contains(gate));
    request.gates.sort();
    request.gates.dedup();
    request.chapter_ids.dedup();
    request.lookbook_kinds.sort();
    request.lookbook_kinds.dedup();
    if request.steps.is_empty() || request.chapter_ids.is_empty() {
        return Err(AppError::invalid(
            "a run needs at least one chapter and one step",
        ));
    }
    if request.lookbook_kinds.is_empty() && request.steps.iter().any(is_lookbook_step) {
        return Err(AppError::invalid(
            "a lookbook run needs at least one lookbook kind",
        ));
    }
    request.beat_seconds = request.beat_seconds.clamp(BEAT_RANGE.0, BEAT_RANGE.1);
    request.max_attempts = request.max_attempts.min(MAX_ATTEMPTS);
    Ok(request)
}

fn is_lookbook_step(step: &WorkflowStep) -> bool {
    matches!(
        step,
        WorkflowStep::LookbookDescription | WorkflowStep::LookbookVisual
    )
}

fn now_text() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}
