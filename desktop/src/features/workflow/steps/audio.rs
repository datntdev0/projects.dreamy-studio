use crate::features::pipeline::jobs::audio::KIND_AUDIO;
use crate::features::pipeline::models::PipelineEvent;
use crate::features::pipeline::models::PipelineSnapshot;
use crate::features::pipeline::models::PipelineTarget;
use crate::features::pipeline::models::TaskRequest;
use crate::features::pipeline::models::TaskStatus;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::production::audiobook::models::Audiobook;
use crate::features::production::audiobook::models::SegmentRequest;
use crate::features::production::audiobook::rules::SegmentState;
use crate::features::production::audiobook::rules::record_of;
use crate::features::production::audiobook::rules::segment_state;
use crate::features::production::audiobook::rules::speaker_of;
use crate::features::production::audiobook::rules::voiced_blocks;
use crate::features::workflow::host::PipelineRequest;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::scheduler::lock;
use crate::features::workflow::steps;
use crate::features::workflow::steps::script::voiced_unit;
use crate::features::workflow::steps::voices::audiobook_files;
use crate::features::workflow::steps::voices::book_of;
use serde_json::json;
use std::collections::BTreeMap;
use std::collections::BTreeSet;
use std::sync::Arc;
use std::sync::Condvar;
use std::sync::Mutex;
use std::sync::PoisonError;
use std::time::Duration;

const PIPELINE_TARGET: &str = "workflow";
const POLL_INTERVAL: Duration = Duration::from_secs(1);
const PROGRESS_START: usize = 10;
const PROGRESS_SPAN: usize = 85;

pub struct AudioStep;

#[derive(Default)]
struct AudioSink {
    state: Mutex<SinkState>,
    signal: Condvar,
}

#[derive(Default)]
struct SinkState {
    finished_tasks: BTreeSet<i64>,
    snapshot: Option<PipelineSnapshot>,
}

impl PipelineTarget for AudioSink {
    fn deliver(&self, event: PipelineEvent) -> Result<(), String> {
        let mut state = lock(&self.state);
        match event {
            PipelineEvent::Task { task, .. } if is_terminal(task.status) => {
                state.finished_tasks.insert(task.id);
            }
            PipelineEvent::Finished { pipeline } => state.snapshot = Some(pipeline),
            _ => {}
        }
        self.signal.notify_all();
        Ok(())
    }
}

impl AudioSink {
    fn wait(&self) -> (usize, Option<PipelineSnapshot>) {
        let state = lock(&self.state);
        let state = if state.snapshot.is_some() {
            state
        } else {
            self.signal
                .wait_timeout(state, POLL_INTERVAL)
                .unwrap_or_else(PoisonError::into_inner)
                .0
        };
        (state.finished_tasks.len(), state.snapshot.clone())
    }
}

impl StepRunner for AudioStep {
    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let sources = steps::sources(ctx)?;
        let saved = voiced_unit(&sources, ctx.job.project_id, &ctx.job.chapter().id)?;
        let files = audiobook_files(ctx).map_err(steps::failure)?;
        let book = book_of(&files).map_err(steps::failure)?;
        let targets = pending_blocks(ctx, &saved.unit, &book);
        if targets.is_empty() {
            return Ok(audio_output(
                &saved.unit,
                &book,
                0,
                &[],
                "Audio đã đủ".to_string(),
            ));
        }
        let requests = segment_requests(&book, &targets)?;
        ctx.check_cancel()?;
        let snapshot = generate(ctx, &saved.unit, requests, &targets)?;
        let book = book_of(&files).map_err(steps::failure)?;
        finished_output(&saved.unit, &book, &snapshot)
    }
}

fn is_terminal(status: TaskStatus) -> bool {
    matches!(
        status,
        TaskStatus::Completed | TaskStatus::Failed | TaskStatus::Cancelled
    )
}

fn pending_blocks<'a>(
    ctx: &StepContext,
    unit: &'a ScriptUnit,
    book: &Audiobook,
) -> Vec<&'a ScriptBlock> {
    let retarget = steps::feedback_targets(&ctx.job.feedback, "block:");
    voiced_blocks(unit)
        .filter(|block| {
            segment_state(book, &unit.id, block) != SegmentState::Done
                || retarget.contains(&block.id)
        })
        .collect()
}

fn segment_requests(
    book: &Audiobook,
    targets: &[&ScriptBlock],
) -> Result<BTreeMap<String, SegmentRequest>, StepFailure> {
    targets
        .iter()
        .map(|block| Ok((block.id.clone(), segment_request(book, block)?)))
        .collect()
}

fn segment_request(book: &Audiobook, block: &ScriptBlock) -> Result<SegmentRequest, StepFailure> {
    let speaker = speaker_of(block);
    let voicing = book.voicing(speaker);
    let voice = voicing.voice.ok_or_else(|| {
        StepFailure::failed(format!(
            "Block {} chưa có giọng đọc cho {}",
            block.id,
            speaker.unwrap_or("người nói")
        ))
    })?;
    Ok(SegmentRequest {
        text: block.text.clone(),
        speaker: speaker.map(str::to_string),
        voice,
        speed: voicing.speed,
        paren: block.paren.clone(),
    })
}

fn task_requests(unit_id: &str, targets: &[&ScriptBlock]) -> Vec<TaskRequest> {
    targets
        .iter()
        .map(|block| TaskRequest {
            chapter_id: unit_id.to_string(),
            passage: None,
            segment_id: Some(block.id.clone()),
            label: String::new(),
        })
        .collect()
}

fn generate(
    ctx: &StepContext,
    unit: &ScriptUnit,
    requests: BTreeMap<String, SegmentRequest>,
    targets: &[&ScriptBlock],
) -> Result<PipelineSnapshot, StepFailure> {
    let sink = Arc::new(AudioSink::default());
    let pipeline_id = ctx
        .host
        .start_pipeline(PipelineRequest {
            kind: KIND_AUDIO,
            project_id: ctx.job.project_id,
            params: json!({ "requests": requests, "target": PIPELINE_TARGET }),
            tasks: task_requests(&unit.id, targets),
            sink: sink.clone(),
        })
        .map_err(steps::failure)?;
    ctx.reporter.pipeline(pipeline_id);
    let snapshot = await_snapshot(ctx, pipeline_id, &sink, targets.len())?;
    ctx.check_cancel()?;
    Ok(snapshot)
}

fn await_snapshot(
    ctx: &StepContext,
    pipeline_id: i64,
    sink: &AudioSink,
    total: usize,
) -> Result<PipelineSnapshot, StepFailure> {
    let mut cancel_sent = false;
    loop {
        if ctx.is_cancelled() && !cancel_sent {
            ctx.host.cancel_pipeline(pipeline_id);
            cancel_sent = true;
        }
        let (finished, snapshot) = sink.wait();
        if let Some(snapshot) = snapshot {
            return Ok(snapshot);
        }
        let percent = PROGRESS_START + PROGRESS_SPAN * finished / total.max(1);
        ctx.reporter
            .progress(percent as u8, &format!("Audio {finished}/{total}"));
    }
}

fn finished_output(
    unit: &ScriptUnit,
    book: &Audiobook,
    snapshot: &PipelineSnapshot,
) -> Result<StepOutput, StepFailure> {
    let generated = snapshot
        .tasks
        .iter()
        .filter(|task| task.status == TaskStatus::Completed)
        .count();
    if generated == 0 {
        return Err(StepFailure::failed(first_error(snapshot)));
    }
    let failed: Vec<String> = snapshot
        .tasks
        .iter()
        .filter(|task| task.status != TaskStatus::Completed)
        .filter_map(|task| task.segment_id.clone())
        .collect();
    let summary = format!(
        "Audio {} đoạn, {}",
        voiced_blocks(unit).count(),
        clock(voiced_seconds(book, unit))
    );
    Ok(audio_output(unit, book, generated, &failed, summary))
}

fn first_error(snapshot: &PipelineSnapshot) -> String {
    snapshot
        .tasks
        .iter()
        .map(|task| task.error.as_str())
        .find(|error| !error.is_empty())
        .unwrap_or("không tạo được đoạn audio nào")
        .to_string()
}

fn audio_output(
    unit: &ScriptUnit,
    book: &Audiobook,
    generated: usize,
    failed: &[String],
    summary: String,
) -> StepOutput {
    StepOutput {
        summary,
        reference: json!({
            "unitId": unit.id,
            "segments": voiced_blocks(unit).count(),
            "generated": generated,
            "failed": failed,
            "seconds": voiced_seconds(book, unit),
        }),
    }
}

pub fn voiced_seconds(book: &Audiobook, unit: &ScriptUnit) -> f64 {
    voiced_blocks(unit)
        .filter_map(|block| record_of(book, &unit.id, &block.id))
        .map(|record| record.dur)
        .sum()
}

fn clock(seconds: f64) -> String {
    let total = seconds.round() as u64;
    format!("{}:{:02}", total / 60, total % 60)
}
