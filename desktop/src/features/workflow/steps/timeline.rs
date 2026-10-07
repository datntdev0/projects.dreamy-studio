use crate::features::postproduction::videoeditor::assemble::DISSOLVE_MS;
use crate::features::postproduction::videoeditor::assemble::FULL_LEVEL;
use crate::features::postproduction::videoeditor::assemble::MAIN_TITLE_MEDIA;
use crate::features::postproduction::videoeditor::assemble::NARRATION_TRACK;
use crate::features::postproduction::videoeditor::assemble::OPENING_FADE_MS;
use crate::features::postproduction::videoeditor::assemble::PICTURE_TRACK;
use crate::features::postproduction::videoeditor::assemble::TITLE_FADE_MS;
use crate::features::postproduction::videoeditor::assemble::TITLE_MS;
use crate::features::postproduction::videoeditor::assemble::TITLE_TRACK;
use crate::features::postproduction::videoeditor::assemble::assembled_tracks;
use crate::features::postproduction::videoeditor::assemble::clip;
use crate::features::postproduction::videoeditor::catalog::NARRATION_PREFIX;
use crate::features::postproduction::videoeditor::catalog::STORYBOARD_PREFIX;
use crate::features::postproduction::videoeditor::models::EncoderClip;
use crate::features::postproduction::videoeditor::models::EncoderMotion;
use crate::features::postproduction::videoeditor::models::EncoderSequence;
use crate::features::postproduction::videoeditor::models::EncoderTimeline;
use crate::features::postproduction::videoeditor::models::EncoderTransition;
use crate::features::postproduction::videoeditor::service::EncoderWorkspace;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatSheet;
use crate::features::production::storybook::rules::has_image;
use crate::features::production::storybook::timing::ChapterTiming;
use crate::features::production::storybook::timing::chapter_timing;
use crate::features::workflow::models::TaskPlan;
use crate::features::workflow::models::TaskScope;
use crate::features::workflow::models::WorkflowChapter;
use crate::features::workflow::scheduler::PlanContext;
use crate::features::workflow::scheduler::SERIAL_CONCURRENCY;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::steps::failure;
use crate::features::workflow::steps::project_dir;
use serde_json::json;
use std::path::Path;

const TASK_ID: &str = "timeline";
const TASK_LABEL: &str = "Timeline";
const NOTHING_READY: &str = "chưa có chương nào đủ audio và ảnh";

pub struct ReadyChapter {
    pub chapter: WorkflowChapter,
    pub sheet: BeatSheet,
    pub timing: ChapterTiming,
}

struct Assembly {
    placed: Vec<String>,
    clips: Vec<EncoderClip>,
    total_ms: i64,
}

pub struct TimelineStep;

impl StepRunner for TimelineStep {
    fn plan(&self, ctx: &PlanContext) -> Result<Vec<TaskPlan>, StepFailure> {
        Ok(vec![TaskPlan {
            id: TASK_ID.to_string(),
            label: TASK_LABEL.to_string(),
            scope: TaskScope {
                chapter_ids: ctx
                    .chapters
                    .iter()
                    .map(|chapter| chapter.id.clone())
                    .collect(),
                entry_id: None,
                variant_ids: Vec::new(),
            },
        }])
    }

    fn concurrency(&self, _parallel: usize) -> usize {
        SERIAL_CONCURRENCY
    }

    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let dir = project_dir(ctx)?;
        let ready = ready_chapters(&dir, &ctx.job.chapters);
        if ready.is_empty() {
            return Err(StepFailure::skipped(NOTHING_READY));
        }
        let assembly = assemble(ctx.job.project_id, &ready);
        let projects = ctx.host.projects().map_err(failure)?;
        let timeline = EncoderTimeline {
            sequence: EncoderSequence::default(),
            media: Vec::new(),
            tracks: assembled_tracks(true, true),
            clips: assembly.clips.clone(),
            updated_at: String::new(),
        };
        EncoderWorkspace::new(projects)
            .save(ctx.job.project_id, timeline)
            .map_err(failure)?;
        Ok(output_of(&assembly))
    }
}

fn ready_chapter(dir: &Path, chapter: &WorkflowChapter) -> Result<ReadyChapter, String> {
    let sheet = StorybookFiles::new(dir)
        .read_sheet(&chapter.id)
        .map_err(|error| error.to_string())?
        .filter(|sheet| !sheet.beats.is_empty())
        .ok_or_else(|| format!("chương {} chưa có beat", chapter.title))?;
    if let Some(beat) = sheet.beats.iter().find(|beat| !has_image(beat)) {
        return Err(format!(
            "chương {} thiếu ảnh beat {}",
            chapter.title, beat.no
        ));
    }
    let timing = chapter_timing(dir, &chapter.id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| format!("chương {} chưa đủ audio", chapter.title))?;
    Ok(ReadyChapter {
        chapter: chapter.clone(),
        sheet,
        timing,
    })
}

pub fn narration_media(project_id: i64, chapter_id: &str) -> String {
    format!("{NARRATION_PREFIX}{project_id}:{chapter_id}")
}

pub fn picture_media(beat: &Beat) -> String {
    format!("{STORYBOARD_PREFIX}{}#0", beat.scene_id)
}

pub fn ready_chapters(dir: &Path, chapters: &[WorkflowChapter]) -> Vec<ReadyChapter> {
    let mut chapters = chapters.to_vec();
    chapters.sort_by_key(|chapter| chapter.seq);
    chapters
        .iter()
        .filter_map(|chapter| ready_chapter(dir, chapter).ok())
        .collect()
}

fn assemble(project_id: i64, ready: &[ReadyChapter]) -> Assembly {
    let mut assembly = Assembly {
        placed: Vec::new(),
        clips: Vec::new(),
        total_ms: 0,
    };
    for chapter in ready {
        let first_number = assembly.clips.len() + 1;
        let clips = chapter_clips(project_id, chapter, assembly.total_ms, first_number);
        assembly.clips.extend(clips);
        assembly.placed.push(chapter.chapter.id.clone());
        assembly.total_ms += chapter.timing.total_ms;
    }
    assembly
}

fn chapter_clips(
    project_id: i64,
    ready: &ReadyChapter,
    offset: i64,
    first_number: usize,
) -> Vec<EncoderClip> {
    let total_ms = ready.timing.total_ms;
    let mut clips = Vec::new();
    let mut voice = clip(
        first_number,
        NARRATION_TRACK,
        &narration_media(project_id, &ready.chapter.id),
        offset,
        total_ms,
    );
    voice.volume = FULL_LEVEL;
    clips.push(voice);
    for (position, beat) in ready.sheet.beats.iter().enumerate() {
        clips.push(picture_clip(
            first_number + clips.len(),
            beat,
            offset,
            position == 0,
        ));
    }
    let mut title = clip(
        first_number + clips.len(),
        TITLE_TRACK,
        MAIN_TITLE_MEDIA,
        offset,
        TITLE_MS.min(total_ms),
    );
    title.transition = EncoderTransition::Fade;
    title.transition_ms = TITLE_FADE_MS;
    title.text = ready.chapter.title.clone();
    clips.push(title);
    clips
}

fn picture_clip(number: usize, beat: &Beat, offset: i64, opening: bool) -> EncoderClip {
    let mut picture = clip(
        number,
        PICTURE_TRACK,
        &picture_media(beat),
        offset + beat.start_ms,
        beat.duration_ms(),
    );
    picture.motion = motion_of(beat);
    picture.transition = if opening {
        EncoderTransition::Fade
    } else {
        EncoderTransition::Dissolve
    };
    picture.transition_ms = if opening {
        OPENING_FADE_MS
    } else {
        DISSOLVE_MS
    };
    picture
}

fn motion_of(beat: &Beat) -> EncoderMotion {
    let shot = beat.shot.to_lowercase();
    if shot.contains("close") {
        EncoderMotion::ZoomOut
    } else if shot.contains("wide") {
        EncoderMotion::ZoomIn
    } else if beat.no.is_multiple_of(2) {
        EncoderMotion::PanLeft
    } else {
        EncoderMotion::PanRight
    }
}

fn output_of(assembly: &Assembly) -> StepOutput {
    let seconds = assembly.total_ms / 1000;
    StepOutput {
        summary: format!(
            "Timeline {} chương, {}:{:02}",
            assembly.placed.len(),
            seconds / 60,
            seconds % 60
        ),
        reference: json!({
            "chapters": assembly.placed,
            "durationMs": assembly.total_ms,
            "clips": assembly.clips.len(),
        }),
    }
}
