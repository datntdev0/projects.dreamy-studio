use crate::features::workflow::models::CellState;
use crate::features::workflow::models::RunOrder;
use crate::features::workflow::models::RunStatus;
use crate::features::workflow::models::WaitReason;
use crate::features::workflow::models::WorkflowCell;
use crate::features::workflow::models::WorkflowRun;
use crate::features::workflow::models::WorkflowStep;
use std::cmp::Reverse;

pub const SERIAL_STEPS: [WorkflowStep; 2] = [WorkflowStep::Voices, WorkflowStep::Lookbook];
const SERIAL_LANE_LIMIT: usize = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Engine {
    Llm,
    Tts,
    Tti,
    Code,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct CellKey {
    pub chapter_id: String,
    pub step: WorkflowStep,
}

impl CellKey {
    pub fn of(cell: &WorkflowCell) -> Self {
        Self {
            chapter_id: cell.chapter_id.clone(),
            step: cell.step,
        }
    }
}

type PriorityKey = (bool, i64, i64, i64);

pub fn engines_of(step: WorkflowStep) -> &'static [Engine] {
    match step {
        WorkflowStep::Script | WorkflowStep::Beats => &[Engine::Llm],
        WorkflowStep::Voices | WorkflowStep::Timeline => &[Engine::Code],
        WorkflowStep::Audio => &[Engine::Tts],
        WorkflowStep::Lookbook => &[Engine::Llm, Engine::Tti],
        WorkflowStep::Images => &[Engine::Tti],
    }
}

pub fn engine_limit(engine: Engine, parallel: usize) -> usize {
    match engine {
        Engine::Llm => parallel,
        Engine::Tts | Engine::Tti => 1,
        Engine::Code => 4,
    }
}

pub fn lane_limit(step: WorkflowStep, parallel: usize) -> usize {
    if SERIAL_STEPS.contains(&step) {
        SERIAL_LANE_LIMIT
    } else {
        parallel
    }
}

pub fn step_index(run: &WorkflowRun, step: WorkflowStep) -> i64 {
    run.steps
        .iter()
        .position(|candidate| *candidate == step)
        .map_or(i64::MAX, |index| index as i64)
}

pub fn previous_step(run: &WorkflowRun, step: WorkflowStep) -> Option<WorkflowStep> {
    let index = run.steps.iter().position(|candidate| *candidate == step)?;
    index.checked_sub(1).map(|previous| run.steps[previous])
}

pub fn chapter_rank(run: &WorkflowRun, chapter_id: &str) -> (Reverse<i64>, i64) {
    run.chapter(chapter_id)
        .map_or((Reverse(0), i64::MAX), |chapter| {
            (Reverse(chapter.priority), chapter.seq)
        })
}

pub fn blocker(run: &WorkflowRun, cell: &WorkflowCell) -> Option<WaitReason> {
    if let Some(reason) = previous_blocker(run, cell) {
        return Some(reason);
    }
    if SERIAL_STEPS.contains(&cell.step) && has_open_earlier(run, cell, Some(cell.step)) {
        return Some(WaitReason::Lane);
    }
    match run.order {
        RunOrder::Pipelined => None,
        RunOrder::Chapter => has_open_earlier(run, cell, None).then_some(WaitReason::Chapter),
        RunOrder::Step => step_blocker(run, cell),
    }
}

pub fn priority(run: &WorkflowRun, cell: &WorkflowCell) -> PriorityKey {
    let fresh = cell.attempts == 0;
    let (Reverse(boost), seq) = chapter_rank(run, &cell.chapter_id);
    let step = step_index(run, cell.step);
    match run.order {
        RunOrder::Pipelined => (fresh, -boost, -step, seq),
        RunOrder::Chapter => (fresh, -boost, seq, step),
        RunOrder::Step => (fresh, step, -boost, seq),
    }
}

pub fn ready_cells(run: &WorkflowRun) -> Vec<&WorkflowCell> {
    let mut ready: Vec<&WorkflowCell> = run
        .cells
        .iter()
        .filter(|cell| cell.state == CellState::Queued && blocker(run, cell).is_none())
        .collect();
    ready.sort_by_key(|cell| priority(run, cell));
    ready
}

pub fn with_wait_reasons(mut run: WorkflowRun) -> WorkflowRun {
    let reasons: Vec<Option<WaitReason>> = run
        .cells
        .iter()
        .map(|cell| wait_reason_of(&run, cell))
        .collect();
    for (cell, reason) in run.cells.iter_mut().zip(reasons) {
        cell.wait_reason = reason;
    }
    run
}

pub fn derive_status(run: &WorkflowRun, active: usize) -> RunStatus {
    if matches!(run.status, RunStatus::Paused | RunStatus::Cancelled) {
        return run.status;
    }
    if run.cells.iter().all(|cell| cell.state.is_settled()) {
        return RunStatus::Completed;
    }
    if run.cells.iter().any(|cell| cell.state == CellState::Review) {
        return RunStatus::Review;
    }
    let failed = run.cells.iter().any(|cell| cell.state == CellState::Failed);
    if failed && active == 0 && ready_cells(run).is_empty() {
        return RunStatus::Failed;
    }
    RunStatus::Running
}

pub fn next_priority(run: &WorkflowRun) -> i64 {
    run.chapters
        .iter()
        .map(|chapter| chapter.priority)
        .max()
        .unwrap_or(0)
        + 1
}

fn wait_reason_of(run: &WorkflowRun, cell: &WorkflowCell) -> Option<WaitReason> {
    if cell.state != CellState::Queued {
        return None;
    }
    blocker(run, cell).or(Some(WaitReason::Lane))
}

fn previous_blocker(run: &WorkflowRun, cell: &WorkflowCell) -> Option<WaitReason> {
    let previous = previous_step(run, cell.step)?;
    let state = run.cell(&cell.chapter_id, previous)?.state;
    match state {
        state if state.is_settled() => None,
        CellState::Review => Some(WaitReason::Checkpoint),
        _ => Some(WaitReason::Previous),
    }
}

fn step_blocker(run: &WorkflowRun, cell: &WorkflowCell) -> Option<WaitReason> {
    let previous = previous_step(run, cell.step)?;
    let open: Vec<&WorkflowCell> = run
        .cells
        .iter()
        .filter(|other| other.step == previous && !other.state.is_settled())
        .collect();
    if open.is_empty() {
        None
    } else if open.iter().any(|other| other.state == CellState::Review) {
        Some(WaitReason::Checkpoint)
    } else {
        Some(WaitReason::Step)
    }
}

fn has_open_earlier(run: &WorkflowRun, cell: &WorkflowCell, step: Option<WorkflowStep>) -> bool {
    let rank = chapter_rank(run, &cell.chapter_id);
    run.cells.iter().any(|other| {
        step.is_none_or(|step| other.step == step)
            && !other.state.is_settled()
            && chapter_rank(run, &other.chapter_id) < rank
    })
}
