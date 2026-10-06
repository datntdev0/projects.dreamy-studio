use crate::features::preproduction::scripting::apply::script_unit;
use crate::features::preproduction::scripting::apply::stored_script;
use crate::features::preproduction::scripting::candidates::Candidate;
use crate::features::preproduction::scripting::candidates::chapter_candidates;
use crate::features::preproduction::scripting::commit::ChapterCommit;
use crate::features::preproduction::scripting::commit::ChapterDraft;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptConfig;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::review::block_template;
use crate::features::preproduction::scripting::review::spoken_words;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::production::audiobook::rules::DIALOGUE_TYPE;
use crate::features::production::audiobook::rules::voiced_blocks;
use crate::features::project::models::ProjectSummary;
use crate::features::workflow::agent::FollowUp;
use crate::features::workflow::agent::ask_session_json;
use crate::features::workflow::agent::session_of;
use crate::features::workflow::models::Narration;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::IdRemap;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepJob;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::source;
use crate::features::workflow::source::ChapterSource;
use crate::features::workflow::steps;
use crate::mcp::sources::Sources;
use crate::mcp::sources::knowledge_lang;
use crate::mcp::sources::project_cast;
use serde::Deserialize;
use serde::Serialize;

const SCRIPT_PROMPT: &str = include_str!("../prompts/script.md");
const NARRATOR_VOICING: &str = include_str!("../prompts/script-narrator.md");
const CAST_VOICING: &str = include_str!("../prompts/script-cast.md");
const RETRY_PROMPT: &str = include_str!("../prompts/script-retry.md");
const HEADING_RULE: &str =
    "  - `heading`: used exactly once, as the first block, with the chapter title.";
const NO_HEADING_RULE: &str = "  - Never use `heading` blocks and do not read the chapter title.";
const PAUSE_RULE: &str =
    "  - `pause`: a silence of `ms` milliseconds (600 to 1500), only at scene changes.";
const NO_PAUSE_RULE: &str =
    "  - Never use `pause` blocks. A scene change still starts a new block.";
pub const BLOCK_TARGET_PREFIX: &str = "block:";
const QUOTE_WORDS: usize = 12;
pub const NARRATION_TYPE: &str = "narration";
pub const HEADING_TYPE: &str = "heading";
const PURPOSE: &str = "workflow script";
const NO_SCRIPT: &str = "chương chưa có script";
const EMPTY_SOURCE: &str = "chương nguồn không có nội dung";
const TEMP_ID_PREFIX: &str = "tmp";
const DRAFT_POINTER: &str = "/reference/draft";
pub const PAUSE_TYPE: &str = "pause";
const PAUSE_MS_MIN: i64 = 600;
const PAUSE_MS_MAX: i64 = 1500;
const BLOCK_TYPES: [&str; 5] = ["heading", "narration", "dialogue", "pause", "note"];

pub struct ScriptStep;

pub struct SavedUnit {
    pub script: Script,
    pub unit: ScriptUnit,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptReference {
    pub unit_id: String,
    pub blocks: usize,
    pub words: i64,
    pub session: String,
    pub source_words: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub draft: Option<ChapterDraft>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Draft {
    blocks: Vec<DraftBlock>,
    new_cast: Vec<DraftMember>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct DraftBlock {
    #[serde(rename = "type")]
    kind: Option<String>,
    text: Option<String>,
    who: Option<String>,
    ms: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct DraftMember {
    name: Option<String>,
}

impl DraftBlock {
    fn kind(&self) -> String {
        self.kind
            .as_deref()
            .unwrap_or_default()
            .trim()
            .to_lowercase()
    }

    fn who(&self) -> &str {
        self.who.as_deref().unwrap_or_default().trim()
    }
}

impl StepRunner for ScriptStep {
    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let sources = steps::sources(ctx)?;
        let project_id = ctx.job.project_id;
        let unit_id = ctx.job.chapter().id.as_str();
        let project = source::project_of(&sources, project_id).map_err(steps::failure)?;
        let script = ensure_script(ctx, &sources)?;
        let chapter =
            source::chapter_source(&sources, &project, unit_id).map_err(steps::failure)?;
        if chapter.paragraphs.is_empty() {
            return Err(StepFailure::skipped(EMPTY_SOURCE));
        }
        ctx.reporter.progress(5, "Đọc chương nguồn");
        let candidates = candidates_of(ctx, &sources, &project, &script, &chapter)?;
        let prompt = script_prompt(ctx, &chapter, &candidates);
        let follow_up = follow_up(ctx, &script)?;
        ctx.reporter.progress(10, "Viết kịch bản");
        let reply = ask_session_json::<Draft>(ctx, PURPOSE, &prompt, follow_up)?;
        ctx.check_cancel()?;
        let draft = chapter_draft(reply.value, candidates, ctx.job);
        script_output(ctx, draft, chapter.words(), &reply.session)
    }

    fn commit(&self, ctx: &StepContext, output: &mut StepOutput) -> Result<IdRemap, StepFailure> {
        let mut reference: ScriptReference = steps::reference_of(output).map_err(steps::failure)?;
        let Some(draft) = reference.draft.take() else {
            return Ok(IdRemap::new());
        };
        ctx.reporter.progress(95, "Lưu kịch bản");
        let saved = commit_draft(ctx, draft)?;
        output.reference = serde_json::to_value(&reference).map_err(steps::failure)?;
        Ok(saved.remap)
    }
}

pub fn saved_unit(sources: &Sources, project_id: i64, unit_id: &str) -> Result<SavedUnit, String> {
    let script = stored_script(sources.details.as_ref(), project_id)?;
    let unit = script_unit(&script, project_id, unit_id)?;
    Ok(SavedUnit { script, unit })
}

pub fn voiced_unit(
    sources: &Sources,
    project_id: i64,
    unit_id: &str,
) -> Result<SavedUnit, StepFailure> {
    let script = stored_script(sources.details.as_ref(), project_id).map_err(steps::failure)?;
    let unit = script_unit(&script, project_id, unit_id)
        .ok()
        .filter(|unit| voiced_blocks(unit).next().is_some())
        .ok_or_else(|| StepFailure::skipped(NO_SCRIPT))?;
    Ok(SavedUnit { script, unit })
}

pub fn blocks_of(unit: &ScriptUnit) -> &[ScriptBlock] {
    unit.blocks.as_deref().unwrap_or_default()
}

pub fn script_lines(blocks: &[ScriptBlock], cast: &[CastMember]) -> String {
    blocks
        .iter()
        .map(|block| script_line(block, cast))
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn numbered_paragraphs(chapter: &ChapterSource) -> String {
    chapter
        .paragraphs
        .iter()
        .enumerate()
        .map(|(index, paragraph)| format!("{}. {paragraph}", index + 1))
        .collect::<Vec<_>>()
        .join("\n")
}

fn audiobook_config() -> ScriptConfig {
    ScriptConfig {
        preset: "audiobook".to_string(),
        unit: "chapter".to_string(),
        types: BLOCK_TYPES.iter().map(ToString::to_string).collect(),
        layout: "page".to_string(),
        source: true,
        speakers: true,
        ranges: false,
        free_units: false,
    }
}

fn ensure_script(ctx: &StepContext, sources: &Sources) -> Result<Script, StepFailure> {
    let project_id = ctx.job.project_id;
    let workspace = ScriptingWorkspace::new(ctx.host.projects().map_err(steps::failure)?);
    let script = Script {
        cfg: audiobook_config(),
        ..Script::default()
    };
    workspace
        .create_if_missing(project_id, script)
        .map_err(steps::failure)?;
    stored_script(sources.details.as_ref(), project_id).map_err(steps::failure)
}

fn candidates_of(
    ctx: &StepContext,
    sources: &Sources,
    project: &ProjectSummary,
    script: &Script,
    chapter: &ChapterSource,
) -> Result<Vec<Candidate>, StepFailure> {
    if ctx.job.narration == Narration::Narrator {
        return Ok(Vec::new());
    }
    let knowledge = project
        .novel_id
        .map(|novel_id| sources.knowledge.get(novel_id, knowledge_lang(project)))
        .transpose()
        .map_err(steps::failure)?;
    Ok(chapter_candidates(
        &project_cast(script),
        knowledge.as_ref(),
        &chapter.text(),
    ))
}

fn commit_draft(ctx: &StepContext, draft: ChapterDraft) -> Result<ChapterCommit, StepFailure> {
    let workspace = ScriptingWorkspace::new(ctx.host.projects().map_err(steps::failure)?);
    let saved = workspace
        .chapter_commit(ctx.job.project_id, &ctx.job.chapter().id, draft)
        .map_err(steps::failure)?;
    ctx.host.scripting_changed(ctx.job.project_id);
    Ok(saved)
}

fn script_prompt(ctx: &StepContext, chapter: &ChapterSource, candidates: &[Candidate]) -> String {
    SCRIPT_PROMPT
        .replace("{{VOICING}}", &voicing(ctx.job.narration, candidates))
        .replace("{{HEADING_RULE}}", heading_rule(ctx.job.heading))
        .replace("{{PAUSE_RULE}}", pause_rule(ctx.job.pause))
        .replace("{{LANGUAGE}}", &chapter.language())
        .replace("{{FEEDBACK}}", &steps::feedback_text(&ctx.job.feedback))
        .replace("{{TITLE}}", &chapter.title)
        .replace("{{SOURCE}}", &numbered_paragraphs(chapter))
}

fn heading_rule(heading: bool) -> &'static str {
    if heading {
        HEADING_RULE
    } else {
        NO_HEADING_RULE
    }
}

fn pause_rule(pause: bool) -> &'static str {
    if pause { PAUSE_RULE } else { NO_PAUSE_RULE }
}

fn follow_up<'a>(
    ctx: &'a StepContext,
    script: &Script,
) -> Result<Option<FollowUp<'a>>, StepFailure> {
    let session = session_of(ctx.job.output.as_ref());
    let Some(session) = session.filter(|_| !ctx.job.feedback.is_empty()) else {
        return Ok(None);
    };
    let blocks = previous_blocks(ctx, script)?;
    let feedback = quoted_feedback(&ctx.job.feedback, &blocks);
    Ok(Some(FollowUp {
        session,
        prompt: RETRY_PROMPT.replace("{{FEEDBACK}}", &steps::feedback_text(&feedback)),
    }))
}

fn previous_blocks(ctx: &StepContext, script: &Script) -> Result<Vec<ScriptBlock>, StepFailure> {
    let draft = ctx
        .job
        .output
        .as_ref()
        .and_then(|output| output.pointer(DRAFT_POINTER));
    if let Some(draft) = draft {
        let draft: ChapterDraft = serde_json::from_value(draft.clone()).map_err(steps::failure)?;
        return Ok(draft.blocks);
    }
    let unit =
        script_unit(script, ctx.job.project_id, &ctx.job.chapter().id).map_err(steps::failure)?;
    Ok(blocks_of(&unit).to_vec())
}

fn quoted_feedback(feedback: &[WorkflowIssue], blocks: &[ScriptBlock]) -> Vec<WorkflowIssue> {
    feedback
        .iter()
        .map(|issue| quoted_issue(issue, blocks))
        .collect()
}

fn quoted_issue(issue: &WorkflowIssue, blocks: &[ScriptBlock]) -> WorkflowIssue {
    let mut quoted = issue.clone();
    let id = issue
        .target
        .as_deref()
        .and_then(|target| target.strip_prefix(BLOCK_TARGET_PREFIX));
    if let Some(block) = blocks.iter().find(|block| Some(block.id.as_str()) == id) {
        let words: Vec<&str> = block.text.split_whitespace().take(QUOTE_WORDS).collect();
        quoted.message = format!("{} (block text: \"{}\")", issue.message, words.join(" "));
    }
    quoted
}

fn voicing(narration: Narration, candidates: &[Candidate]) -> String {
    match narration {
        Narration::Narrator => NARRATOR_VOICING.to_string(),
        Narration::Cast => CAST_VOICING.replace("{{CAST}}", &candidate_lines(candidates)),
    }
}

fn candidate_lines(candidates: &[Candidate]) -> String {
    candidates
        .iter()
        .map(Candidate::line)
        .collect::<Vec<_>>()
        .join("\n")
}

fn script_line(block: &ScriptBlock, cast: &[CastMember]) -> String {
    let text = if block.kind == PAUSE_TYPE {
        format!("{} ms", block.ms)
    } else {
        block.text.clone()
    };
    match speaker_label(block, cast) {
        Some(label) => format!("[{}] {} ({label}): {text}", block.id, block.kind),
        None => format!("[{}] {}: {text}", block.id, block.kind),
    }
}

fn speaker_label(block: &ScriptBlock, cast: &[CastMember]) -> Option<String> {
    if block.who.is_empty() {
        return None;
    }
    let name = cast
        .iter()
        .find(|member| member.id == block.who)
        .map_or(block.who.as_str(), |member| member.name.as_str());
    Some(name.to_string())
}

fn chapter_draft(draft: Draft, candidates: Vec<Candidate>, job: &StepJob) -> ChapterDraft {
    ChapterDraft {
        blocks: script_blocks(draft.blocks, job),
        new_cast: declared_names(&draft.new_cast, job.narration),
        candidates,
    }
}

fn declared_names(members: &[DraftMember], narration: Narration) -> Vec<String> {
    if narration == Narration::Narrator {
        return Vec::new();
    }
    members
        .iter()
        .map(|member| member.name.as_deref().unwrap_or_default().trim())
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .collect()
}

fn script_blocks(draft: Vec<DraftBlock>, job: &StepJob) -> Vec<ScriptBlock> {
    let mut blocks: Vec<ScriptBlock> = draft
        .into_iter()
        .filter_map(|block| script_block(block, job.narration))
        .filter(|block| is_wanted(block, job))
        .collect();
    for (index, block) in blocks.iter_mut().enumerate() {
        block.id = format!("{TEMP_ID_PREFIX}{}", index + 1);
    }
    blocks
}

fn is_wanted(block: &ScriptBlock, job: &StepJob) -> bool {
    match block.kind.as_str() {
        HEADING_TYPE => job.heading,
        PAUSE_TYPE => job.pause,
        _ => true,
    }
}

fn block_kind(draft: &DraftBlock, narration: Narration) -> String {
    let kind = draft.kind();
    if narration == Narration::Narrator && kind == DIALOGUE_TYPE {
        NARRATION_TYPE.to_string()
    } else {
        kind
    }
}

fn script_block(draft: DraftBlock, narration: Narration) -> Option<ScriptBlock> {
    let kind = block_kind(&draft, narration);
    let text = draft.text.as_deref().unwrap_or_default().trim().to_string();
    if text.is_empty() && kind != PAUSE_TYPE {
        return None;
    }
    let who = if kind == DIALOGUE_TYPE {
        draft.who().to_string()
    } else {
        String::new()
    };
    let ms = if kind == PAUSE_TYPE {
        draft
            .ms
            .unwrap_or_default()
            .clamp(PAUSE_MS_MIN, PAUSE_MS_MAX)
    } else {
        0
    };
    Some(ScriptBlock {
        kind,
        text,
        who,
        ms,
        ..block_template()
    })
}

fn script_output(
    ctx: &StepContext,
    draft: ChapterDraft,
    source_words: usize,
    session: &str,
) -> Result<StepOutput, StepFailure> {
    let words = spoken_words(&draft.blocks);
    let summary = format!(
        "Script {} block, {} từ",
        draft.blocks.len(),
        thousands(words)
    );
    let reference = ScriptReference {
        unit_id: ctx.job.chapter().id.clone(),
        blocks: draft.blocks.len(),
        words,
        session: session.to_string(),
        source_words,
        draft: Some(draft),
    };
    Ok(StepOutput {
        summary,
        reference: serde_json::to_value(&reference).map_err(steps::failure)?,
    })
}

fn thousands(value: i64) -> String {
    let digits = value.to_string();
    let mut grouped = String::new();
    for (index, digit) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index).is_multiple_of(3) {
            grouped.push('.');
        }
        grouped.push(digit);
    }
    grouped
}
