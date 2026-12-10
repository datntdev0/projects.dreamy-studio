use crate::features::pipeline::executor::PipelineLimits;
use crate::features::preproduction::scripting::chapters::ProjectChapter;
use crate::features::preproduction::scripting::chapters::project_chapters;
use crate::features::workflow::agent::forget_session;
use crate::features::workflow::agent::session_of;
use crate::features::workflow::host::WorkflowHost;
use crate::features::workflow::models::CellState;
use crate::features::workflow::models::CheckLayer;
use crate::features::workflow::models::ControlAction;
use crate::features::workflow::models::ControlTarget;
use crate::features::workflow::models::LogLevel;
use crate::features::workflow::models::ReviewDecision;
use crate::features::workflow::models::RunStatus;
use crate::features::workflow::models::WorkflowChapter;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowEvent;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::models::WorkflowLogEntry;
use crate::features::workflow::models::WorkflowRun;
use crate::features::workflow::models::WorkflowSink;
use crate::features::workflow::models::WorkflowStartRequest;
use crate::features::workflow::models::WorkflowStep;
use crate::features::workflow::repository::CellRecord;
use crate::features::workflow::repository::NewRun;
use crate::features::workflow::repository::WorkflowRepository;
use crate::features::workflow::rules::CellKey;
use crate::features::workflow::rules::derive_status;
use crate::features::workflow::rules::next_priority;
use crate::features::workflow::rules::ready_cells;
use crate::features::workflow::rules::with_wait_reasons;
use crate::features::workflow::scheduler::ActiveKey;
use crate::features::workflow::scheduler::IdRemap;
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
                order: request.order,
                max_attempts: request.max_attempts,
                beat_seconds: request.beat_seconds,
                narration: request.narration,
                heading: request.heading,
                pause: request.pause,
                steps: &request.steps,
                gates: &request.gates,
                chapters: &chapters,
                now: &now,
            })?;
            let text = format!(
                "bắt đầu {} chương, {} bước, thứ tự {}",
                chapters.len(),
                request.steps.len(),
                request.order.as_str()
            );
            log(&repo, run_id, LogLevel::Info, None, &text)?;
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
            let mut cell = require_cell(&repo, run_id, &review.chapter_id, review.step)?;
            let now = now_text();
            match decision {
                ReviewDecision::Approve => {
                    cell.state = CellState::Done;
                    cell.progress = 100;
                    save_deliverable(&repo, run_id, &cell, &now)?;
                    log_cell(&repo, run_id, &cell, LogLevel::Ok, "đã duyệt và lưu")?;
                }
                ReviewDecision::Regenerate => {
                    let issues = review_feedback(&review.checks);
                    restart(&repo, run_id, &mut cell, issues)?;
                    log_cell(&repo, run_id, &cell, LogLevel::Info, "làm lại theo góp ý")?;
                }
            }
            repo.close_review(review_id, decision, &now)?;
            repo.save_cell(run_id, &cell, &now)?;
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
                repo.save_run(run.id, RunStatus::Paused, run.order, &now)?;
                self.scheduler().cancel(&self.dir, run.id, None);
            }
            ControlAction::Cancel => {
                repo.save_run(run.id, RunStatus::Cancelled, run.order, &now)?;
                self.scheduler().cancel(&self.dir, run.id, None);
            }
            ControlAction::Resume => repo.save_run(run.id, RunStatus::Running, run.order, &now)?,
            ControlAction::Retry => {
                for mut cell in repo.cells(run.id)? {
                    if cell.state == CellState::Failed {
                        restart(repo, run.id, &mut cell, Vec::new())?;
                        repo.save_cell(run.id, &cell, &now)?;
                    }
                }
                repo.save_run(run.id, RunStatus::Running, run.order, &now)?;
            }
            ControlAction::Reorder => {
                let order = target
                    .order
                    .ok_or_else(|| AppError::invalid("reorder needs an order"))?;
                repo.save_run(run.id, run.status, order, &now)?;
            }
            ControlAction::Prioritize => {
                let chapter_id = require_chapter(run, target)?;
                repo.set_priority(run.id, chapter_id, next_priority(run))?;
            }
            ControlAction::Skip | ControlAction::Rerun => {
                self.reset_cell(repo, run, action, target, &now)?;
            }
        }
        log(
            repo,
            run.id,
            LogLevel::Info,
            None,
            &control_text(action, target),
        )
    }

    fn reset_cell(
        &self,
        repo: &WorkflowRepository,
        run: &WorkflowRun,
        action: ControlAction,
        target: &ControlTarget,
        now: &str,
    ) -> AppResult<()> {
        let chapter_id = require_chapter(run, target)?;
        let step = target
            .step
            .ok_or_else(|| AppError::invalid("this action needs a step"))?;
        let mut cell = require_cell(repo, run.id, chapter_id, step)?;
        if cell.state.is_active() {
            return Err(AppError::invalid("the cell is running"));
        }
        if let Some(review) = repo.open_review_of(run.id, chapter_id, step)? {
            repo.close_review(review.id, ReviewDecision::Regenerate, now)?;
        }
        if action == ControlAction::Skip {
            cell.state = CellState::Skipped;
        } else {
            let comments = run
                .cell(chapter_id, step)
                .map_or_else(Vec::new, |cell| comments_of(&cell.checks));
            restart(repo, run.id, &mut cell, comments)?;
        }
        repo.save_cell(run.id, &cell, now)?;
        if matches!(run.status, RunStatus::Completed | RunStatus::Failed) {
            repo.save_run(run.id, RunStatus::Running, run.order, now)?;
        }
        Ok(())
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
        for mut cell in repo.cells(run_id)? {
            let key = self.active_key(run_id, &cell.chapter_id, cell.step);
            if cell.state.is_active() && !self.scheduler().is_active(&key) {
                interrupt(&mut cell);
                repo.save_cell(run_id, &cell, &now)?;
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
        let run = require_run(&repo, run_id)?;
        if matches!(run.status, RunStatus::Running | RunStatus::Review) {
            let ready: Vec<CellKey> = ready_cells(&run).into_iter().map(CellKey::of).collect();
            let parallel = self.parallel_tasks();
            for key in ready {
                if self.scheduler().has_slot(key.step, parallel) {
                    self.launch(&repo, &run, key)?;
                }
            }
        }
        self.refresh(&repo, run_id)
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

    fn forget_replaced(&self, previous: Option<&str>, cell: &CellRecord) {
        let current = session_of(cell.output.as_ref());
        if let Some(session) = previous.filter(|session| current != Some(*session)) {
            self.forget(session);
        }
    }

    fn launch(&self, repo: &WorkflowRepository, run: &WorkflowRun, key: CellKey) -> AppResult<()> {
        let mut cell = require_cell(repo, run.id, &key.chapter_id, key.step)?;
        cell.state = CellState::Running;
        cell.attempts += 1;
        cell.progress = 0;
        cell.note.clear();
        cell.pipeline_id = None;
        repo.save_cell(run.id, &cell, &now_text())?;
        let text = format!("bắt đầu, lần {}", cell.attempts);
        log_cell(repo, run.id, &cell, LogLevel::Info, &text)?;
        let job = StepJob {
            run_id: run.id,
            project_id: run.project_id,
            chapter: run
                .chapter(&key.chapter_id)
                .cloned()
                .ok_or_else(|| AppError::not_found("chapter is not in the run"))?,
            chapters: run.chapters.clone(),
            step: key.step,
            attempt: cell.attempts,
            beat_seconds: run.beat_seconds,
            narration: run.narration,
            heading: run.heading,
            pause: run.pause,
            feedback: cell.feedback.clone(),
            output: cell.output.clone(),
        };
        let active = self.active_key(run.id, &key.chapter_id, key.step);
        let cancel = self.scheduler().claim(active.clone());
        let workspace = self.clone();
        std::thread::spawn(move || workspace.execute(job, active, cancel));
        Ok(())
    }

    fn execute(self, job: StepJob, key: ActiveKey, cancel: Arc<AtomicBool>) {
        let reporter = CellReporter {
            workspace: self.clone(),
            run_id: job.run_id,
            cell: key.cell.clone(),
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
            let _ = self.write_log(job.run_id, LogLevel::Err, Some(&key.cell), &error.detail);
        }
        self.scheduler().release(&key);
        self.tick(job.run_id);
    }

    fn perform(&self, ctx: &StepContext, reporter: &CellReporter) -> Outcome {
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
        let cell = require_cell(&repo, job.run_id, &job.chapter.id, job.step)?;
        Ok(settlement(&run, &cell, checks) != Settlement::Retry)
    }

    fn finish(&self, job: &StepJob, outcome: Outcome) -> AppResult<()> {
        let _gate = self.scheduler().gate();
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        let run = require_run(&repo, job.run_id)?;
        let mut cell = require_cell(&repo, job.run_id, &job.chapter.id, job.step)?;
        let now = now_text();
        match outcome {
            Outcome::Cancelled => {
                interrupt(&mut cell);
                log_cell(&repo, run.id, &cell, LogLevel::Warn, "đã dừng giữa chừng")?;
            }
            Outcome::Failed(message) => {
                cell.state = CellState::Failed;
                cell.note.clone_from(&message);
                log_cell(&repo, run.id, &cell, LogLevel::Err, &message)?;
            }
            Outcome::Verified(output, checks) => {
                repo.insert_checks(
                    run.id,
                    &cell.chapter_id,
                    cell.step,
                    job.attempt,
                    &checks,
                    &now,
                )?;
                if !checks.is_empty() {
                    log_cell(&repo, run.id, &cell, LogLevel::Check, &check_text(&checks))?;
                }
                let previous = session_of(cell.output.as_ref()).map(String::from);
                settle(&repo, &run, &mut cell, output, &checks, &now)?;
                self.forget_replaced(previous.as_deref(), &cell);
            }
        }
        repo.save_cell(run.id, &cell, &now)?;
        self.refresh(&repo, run.id)
    }

    fn refresh(&self, repo: &WorkflowRepository, run_id: i64) -> AppResult<()> {
        let run = require_run(repo, run_id)?;
        let status = derive_status(&run, self.scheduler().active_count(&self.dir, run_id));
        if status != run.status {
            repo.save_run(run_id, status, run.order, &now_text())?;
        }
        self.publish(repo, run_id)
    }

    fn publish(&self, repo: &WorkflowRepository, run_id: i64) -> AppResult<()> {
        let run = require_run(repo, run_id)?;
        self.service.publish(&with_wait_reasons(run));
        Ok(())
    }

    fn update_cell(&self, run_id: i64, key: &CellKey, change: &dyn Fn(&mut CellRecord)) {
        let _ = self.try_update_cell(run_id, key, change);
    }

    fn try_update_cell(
        &self,
        run_id: i64,
        key: &CellKey,
        change: &dyn Fn(&mut CellRecord),
    ) -> AppResult<()> {
        let _gate = self.scheduler().gate();
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        let mut cell = require_cell(&repo, run_id, &key.chapter_id, key.step)?;
        change(&mut cell);
        repo.save_cell(run_id, &cell, &now_text())?;
        self.publish(&repo, run_id)
    }

    fn write_log(
        &self,
        run_id: i64,
        level: LogLevel,
        cell: Option<&CellKey>,
        text: &str,
    ) -> AppResult<()> {
        let _gate = self.scheduler().gate();
        let db = self.database()?;
        let repo = WorkflowRepository::new(db.connection());
        repo.append_log(
            run_id,
            &WorkflowLogEntry {
                time: now_text(),
                level,
                step: cell.map(|cell| cell.step),
                chapter_id: cell.map(|cell| cell.chapter_id.clone()),
                text: text.to_string(),
            },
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

    fn active_key(&self, run_id: i64, chapter_id: &str, step: WorkflowStep) -> ActiveKey {
        ActiveKey {
            dir: self.dir.clone(),
            run_id,
            cell: CellKey {
                chapter_id: chapter_id.to_string(),
                step,
            },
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

struct CellReporter {
    workspace: WorkflowWorkspace,
    run_id: i64,
    cell: CellKey,
}

impl CellReporter {
    fn verifying(&self) {
        self.workspace
            .update_cell(self.run_id, &self.cell, &mark_verifying);
    }
}

impl StepReporter for CellReporter {
    fn progress(&self, value: u8, note: &str) {
        let note = note.to_string();
        self.workspace
            .update_cell(self.run_id, &self.cell, &|cell| {
                cell.progress = value.min(100);
                cell.note.clone_from(&note);
            });
    }

    fn log(&self, level: LogLevel, text: &str) {
        let _ = self
            .workspace
            .write_log(self.run_id, level, Some(&self.cell), text);
    }

    fn pipeline(&self, pipeline_id: i64) {
        self.workspace
            .update_cell(self.run_id, &self.cell, &|cell| {
                cell.pipeline_id = Some(pipeline_id);
            });
    }
}

fn mark_verifying(cell: &mut CellRecord) {
    cell.state = CellState::Verifying;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Settlement {
    Checkpoint,
    Done,
    Retry,
    Exhausted,
}

fn settlement(run: &WorkflowRun, cell: &CellRecord, checks: &[WorkflowCheck]) -> Settlement {
    let passed = checks.iter().all(|check| check.pass);
    if passed && run.is_gate(cell.step) {
        Settlement::Checkpoint
    } else if passed {
        Settlement::Done
    } else if cell.attempts <= run.max_attempts {
        Settlement::Retry
    } else {
        Settlement::Exhausted
    }
}

fn failed_outcome(failure: StepFailure) -> Outcome {
    match failure {
        StepFailure::Cancelled => Outcome::Cancelled,
        StepFailure::Failed(message) => Outcome::Failed(message),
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
    cell: &mut CellRecord,
    output: StepOutput,
    checks: &[WorkflowCheck],
    now: &str,
) -> AppResult<()> {
    let settlement = settlement(run, cell, checks);
    let summary = output.summary.clone();
    cell.output = Some(json!({ "summary": output.summary, "reference": output.reference }));
    cell.progress = 100;
    match settlement {
        Settlement::Checkpoint => {
            cell.state = CellState::Review;
            cell.note.clone_from(&summary);
            repo.insert_review(run.id, &cell.chapter_id, cell.step, &summary, checks, now)?;
            log_cell(repo, run.id, cell, LogLevel::Info, "chờ duyệt checkpoint")
        }
        Settlement::Done => {
            cell.state = CellState::Done;
            cell.note.clone_from(&summary);
            cell.feedback.clear();
            save_deliverable(repo, run.id, cell, now)?;
            let text = format!("đã lưu: {summary}");
            log_cell(repo, run.id, cell, LogLevel::Ok, &text)
        }
        Settlement::Retry => {
            requeue(cell, failed_issues(checks), false);
            cell.progress = 0;
            let text = format!("verify chưa đạt, chạy lại lần {}", cell.attempts + 1);
            log_cell(repo, run.id, cell, LogLevel::Warn, &text)
        }
        Settlement::Exhausted => {
            cell.state = CellState::Review;
            cell.note = format!("verify chưa đạt sau {} lần", cell.attempts);
            let text = format!("{} · {summary}", cell.note);
            repo.insert_review(run.id, &cell.chapter_id, cell.step, &text, checks, now)?;
            log_cell(repo, run.id, cell, LogLevel::Warn, &cell.note.clone())
        }
    }
}

fn save_deliverable(
    repo: &WorkflowRepository,
    run_id: i64,
    cell: &CellRecord,
    now: &str,
) -> AppResult<()> {
    let output = cell.output.clone().unwrap_or(Value::Null);
    let summary = output
        .get("summary")
        .and_then(Value::as_str)
        .unwrap_or(&cell.note)
        .to_string();
    let reference = output.get("reference").cloned().unwrap_or(Value::Null);
    repo.insert_deliverable(
        run_id,
        &cell.chapter_id,
        cell.step,
        &summary,
        &reference,
        now,
    )?;
    Ok(())
}

fn restart(
    repo: &WorkflowRepository,
    run_id: i64,
    cell: &mut CellRecord,
    feedback: Vec<WorkflowIssue>,
) -> AppResult<()> {
    repo.delete_checks(run_id, &cell.chapter_id, cell.step)?;
    requeue(cell, feedback, true);
    Ok(())
}

fn requeue(cell: &mut CellRecord, feedback: Vec<WorkflowIssue>, reset: bool) {
    cell.state = CellState::Queued;
    cell.progress = 0;
    cell.note.clear();
    cell.feedback = feedback;
    if reset {
        cell.attempts = 0;
        cell.output = session_of(cell.output.as_ref())
            .map(|session| json!({ "reference": { "session": session } }));
    }
}

fn interrupt(cell: &mut CellRecord) {
    cell.state = CellState::Queued;
    cell.attempts = cell.attempts.saturating_sub(1);
    cell.progress = 0;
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
    if let Some(order) = target.order {
        text.push_str(&format!(" → {}", order.as_str()));
    }
    if let Some(chapter_id) = &target.chapter_id {
        text.push_str(&format!(" chương {chapter_id}"));
    }
    if let Some(step) = target.step {
        text.push_str(&format!(" bước {}", step.as_str()));
    }
    text
}

fn log(
    repo: &WorkflowRepository,
    run_id: i64,
    level: LogLevel,
    cell: Option<&CellRecord>,
    text: &str,
) -> AppResult<()> {
    repo.append_log(
        run_id,
        &WorkflowLogEntry {
            time: now_text(),
            level,
            step: cell.map(|cell| cell.step),
            chapter_id: cell.map(|cell| cell.chapter_id.clone()),
            text: text.to_string(),
        },
    )?;
    Ok(())
}

fn log_cell(
    repo: &WorkflowRepository,
    run_id: i64,
    cell: &CellRecord,
    level: LogLevel,
    text: &str,
) -> AppResult<()> {
    log(repo, run_id, level, Some(cell), text)
}

fn require_run(repo: &WorkflowRepository, run_id: i64) -> AppResult<WorkflowRun> {
    repo.load(run_id)?
        .ok_or_else(|| AppError::not_found(format!("workflow run {run_id} does not exist")))
}

fn require_cell(
    repo: &WorkflowRepository,
    run_id: i64,
    chapter_id: &str,
    step: WorkflowStep,
) -> AppResult<CellRecord> {
    repo.cell(run_id, chapter_id, step)?.ok_or_else(|| {
        AppError::not_found(format!(
            "cell {chapter_id}/{} does not exist",
            step.as_str()
        ))
    })
}

fn require_chapter<'a>(run: &WorkflowRun, target: &'a ControlTarget) -> AppResult<&'a str> {
    let chapter_id = target
        .chapter_id
        .as_deref()
        .ok_or_else(|| AppError::invalid("this action needs a chapter"))?;
    run.chapter(chapter_id)
        .map(|_| chapter_id)
        .ok_or_else(|| AppError::not_found(format!("chapter {chapter_id} is not in the run")))
}

fn run_chapter(available: &[ProjectChapter], id: &str) -> AppResult<WorkflowChapter> {
    available
        .iter()
        .find(|chapter| chapter.id == id)
        .map(|chapter| WorkflowChapter {
            id: chapter.id.clone(),
            seq: chapter.seq,
            title: chapter.title.clone(),
            priority: 0,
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
    if request.steps.is_empty() || request.chapter_ids.is_empty() {
        return Err(AppError::invalid(
            "a run needs at least one chapter and one step",
        ));
    }
    request.beat_seconds = request.beat_seconds.clamp(BEAT_RANGE.0, BEAT_RANGE.1);
    request.max_attempts = request.max_attempts.min(MAX_ATTEMPTS);
    Ok(request)
}

fn now_text() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}
