use crate::features::workflow::models::RunStatus;
use crate::features::workflow::models::TaskState;
use crate::features::workflow::models::WaitReason;
use crate::features::workflow::models::WorkflowRun;
use crate::features::workflow::models::WorkflowStep;
use crate::features::workflow::models::WorkflowTask;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Engine {
    Llm,
    Tts,
    Tti,
    Code,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TaskKey {
    pub step: WorkflowStep,
    pub task_id: String,
}

impl TaskKey {
    pub fn of(task: &WorkflowTask) -> Self {
        Self {
            step: task.step,
            task_id: task.id.clone(),
        }
    }
}

pub fn engines_of(step: WorkflowStep) -> &'static [Engine] {
    match step {
        WorkflowStep::Script | WorkflowStep::Beats => &[Engine::Llm],
        WorkflowStep::Voices | WorkflowStep::Timeline => &[Engine::Code],
        WorkflowStep::Audio => &[Engine::Tts],
        WorkflowStep::LookbookDescription => &[Engine::Llm],
        WorkflowStep::LookbookVisual | WorkflowStep::Images => &[Engine::Tti],
    }
}

pub fn engine_limit(step: WorkflowStep, engine: Engine, parallel: usize) -> usize {
    match engine {
        Engine::Llm => parallel,
        Engine::Tti if step == WorkflowStep::LookbookVisual => parallel,
        Engine::Tts | Engine::Tti => 1,
        Engine::Code => 4,
    }
}

pub fn current_step(run: &WorkflowRun) -> Option<WorkflowStep> {
    run.steps
        .iter()
        .copied()
        .find(|step| !is_step_settled(run, *step))
}

pub fn ready_tasks(run: &WorkflowRun) -> Vec<&WorkflowTask> {
    let Some(step) = current_step(run) else {
        return Vec::new();
    };
    run.step_tasks(step)
        .filter(|task| task.state == TaskState::Queued)
        .collect()
}

pub fn with_wait_reasons(mut run: WorkflowRun) -> WorkflowRun {
    let current = current_step(&run);
    let reviewing = current.is_some_and(|step| {
        run.step_tasks(step)
            .any(|task| task.state == TaskState::Review)
    });
    for task in &mut run.tasks {
        task.wait_reason = wait_reason_of(task, current, reviewing);
    }
    run
}

pub fn derive_status(run: &WorkflowRun, active: usize) -> RunStatus {
    if matches!(run.status, RunStatus::Paused | RunStatus::Cancelled) {
        return run.status;
    }
    let Some(step) = current_step(run) else {
        return RunStatus::Completed;
    };
    if !run.is_planned(step) {
        return if run.status == RunStatus::Failed {
            RunStatus::Failed
        } else {
            RunStatus::Running
        };
    }
    if run.tasks.iter().any(|task| task.state == TaskState::Review) {
        return RunStatus::Review;
    }
    let failed = run.tasks.iter().any(|task| task.state == TaskState::Failed);
    if failed && active == 0 && ready_tasks(run).is_empty() {
        return RunStatus::Failed;
    }
    RunStatus::Running
}

fn is_step_settled(run: &WorkflowRun, step: WorkflowStep) -> bool {
    run.is_planned(step) && run.step_tasks(step).all(|task| task.state.is_settled())
}

fn wait_reason_of(
    task: &WorkflowTask,
    current: Option<WorkflowStep>,
    reviewing: bool,
) -> Option<WaitReason> {
    if task.state != TaskState::Queued {
        return None;
    }
    match current {
        Some(step) if step == task.step => Some(WaitReason::Lane),
        Some(_) if reviewing => Some(WaitReason::Checkpoint),
        Some(_) => Some(WaitReason::Step),
        None => None,
    }
}
