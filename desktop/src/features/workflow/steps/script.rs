use crate::features::preproduction::scripting::apply::apply_to_unit;
use crate::features::preproduction::scripting::apply::script_unit;
use crate::features::preproduction::scripting::apply::stored_script;
use crate::features::preproduction::scripting::files::ScriptFiles;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptConfig;
use crate::features::preproduction::scripting::models::ScriptFile;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::review::block_template;
use crate::features::preproduction::scripting::review::spoken_words;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::production::audiobook::rules::DIALOGUE_TYPE;
use crate::features::project::models::ProjectSummary;
use crate::features::workflow::agent::FollowUp;
use crate::features::workflow::agent::ask_session_json;
use crate::features::workflow::agent::session_of;
use crate::features::workflow::models::Narration;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepJob;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::source;
use crate::features::workflow::source::ChapterSource;
use crate::features::workflow::steps;
use crate::mcp::sources::Sources;
use crate::mcp::sources::project_cast;
use crate::models::error::AppError;
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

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
const NEW_SPEAKER_PREFIX: &str = "new:";
const EXTRA_KIND: &str = "extra";
const MEMBER_ID_PREFIX: &str = "spk";
const MEMBER_ID_LENGTH: usize = 9;
pub const PAUSE_TYPE: &str = "pause";
const PAUSE_MS_MIN: i64 = 600;
const PAUSE_MS_MAX: i64 = 1500;
const BLOCK_TYPES: [&str; 5] = ["heading", "narration", "dialogue", "pause", "note"];

pub struct ScriptStep;

pub struct SavedUnit {
    pub script: Script,
    pub unit: ScriptUnit,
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
        let unit_id = ctx.job.chapter.id.as_str();
        let project = source::project_of(&sources, project_id).map_err(steps::failure)?;
        let script = ensure_script(ctx, &sources)?;
        let chapter =
            source::chapter_source(&sources, &project, unit_id).map_err(steps::failure)?;
        ctx.reporter.progress(5, "Đọc chương nguồn");
        let cast = project_cast(&project, &script, &sources).map_err(steps::failure)?;
        let prompt = script_prompt(ctx, &chapter, &cast);
        let follow_up = follow_up(ctx, &script)?;
        ctx.reporter.progress(10, "Viết kịch bản");
        let reply = ask_session_json::<Draft>(ctx, PURPOSE, &prompt, follow_up)?;
        let draft = reply.value;
        ctx.check_cancel()?;
        ctx.reporter.progress(80, "Lưu kịch bản");
        let cast = match ctx.job.narration {
            Narration::Narrator => cast,
            Narration::Cast => register_speakers(ctx, &sources, &project, &draft, &cast)?,
        };
        let blocks = script_blocks(draft.blocks, &cast, ctx.job);
        let saved = apply_to_unit(sources.details.as_ref(), project_id, unit_id, blocks)
            .map_err(steps::failure)?;
        Ok(script_output(&saved, chapter.words(), &reply.session))
    }
}

pub fn saved_unit(sources: &Sources, project_id: i64, unit_id: &str) -> Result<SavedUnit, String> {
    let script = stored_script(sources.details.as_ref(), project_id)?;
    let unit = script_unit(&script, project_id, unit_id)?;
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
    if let Some(script) = sources.details.script(project_id).map_err(steps::failure)? {
        return Ok(script);
    }
    let workspace = ScriptingWorkspace::new(ctx.host.projects().map_err(steps::failure)?);
    let script = Script {
        cfg: audiobook_config(),
        ..Script::default()
    };
    workspace.save(project_id, script).map_err(steps::failure)?;
    stored_script(sources.details.as_ref(), project_id).map_err(steps::failure)
}

fn script_prompt(ctx: &StepContext, chapter: &ChapterSource, cast: &[CastMember]) -> String {
    SCRIPT_PROMPT
        .replace("{{VOICING}}", &voicing(ctx.job.narration, cast))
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
    let unit =
        script_unit(script, ctx.job.project_id, &ctx.job.chapter.id).map_err(steps::failure)?;
    let feedback = quoted_feedback(&ctx.job.feedback, blocks_of(&unit));
    Ok(Some(FollowUp {
        session,
        prompt: RETRY_PROMPT.replace("{{FEEDBACK}}", &steps::feedback_text(&feedback)),
    }))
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

fn voicing(narration: Narration, cast: &[CastMember]) -> String {
    match narration {
        Narration::Narrator => NARRATOR_VOICING.to_string(),
        Narration::Cast => CAST_VOICING.replace("{{CAST}}", &cast_lines(cast)),
    }
}

fn cast_lines(cast: &[CastMember]) -> String {
    cast.iter()
        .map(|member| format!("{} — {}", member.id, member.name))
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

fn same_name(left: &str, right: &str) -> bool {
    left.trim().to_lowercase() == right.trim().to_lowercase()
}

fn speaker_name(who: &str) -> &str {
    who.strip_prefix(NEW_SPEAKER_PREFIX).unwrap_or(who).trim()
}

fn find_member<'a>(cast: &'a [CastMember], who: &str) -> Option<&'a CastMember> {
    cast.iter().find(|member| member.id == who).or_else(|| {
        cast.iter()
            .find(|member| same_name(&member.name, speaker_name(who)))
    })
}

fn unresolved_names(draft: &Draft, cast: &[CastMember]) -> Vec<String> {
    let spoken = draft
        .blocks
        .iter()
        .filter(|block| block.kind() == DIALOGUE_TYPE)
        .map(DraftBlock::who)
        .filter(|who| !who.is_empty() && find_member(cast, who).is_none())
        .map(speaker_name);
    let declared = draft
        .new_cast
        .iter()
        .map(|member| member.name.as_deref().unwrap_or_default().trim())
        .filter(|name| !name.is_empty() && find_member(cast, name).is_none());
    let mut names: Vec<String> = Vec::new();
    for name in spoken.chain(declared) {
        if !names.iter().any(|known| same_name(known, name)) {
            names.push(name.to_string());
        }
    }
    names
}

fn register_speakers(
    ctx: &StepContext,
    sources: &Sources,
    project: &ProjectSummary,
    draft: &Draft,
    cast: &[CastMember],
) -> Result<Vec<CastMember>, StepFailure> {
    let names = unresolved_names(draft, cast);
    if !names.is_empty() {
        let first = cast.iter().map(|member| member.c).max().unwrap_or(-1) + 1;
        add_members(ctx, &names, first)?;
    }
    let script =
        stored_script(sources.details.as_ref(), ctx.job.project_id).map_err(steps::failure)?;
    project_cast(project, &script, sources).map_err(steps::failure)
}

fn add_members(ctx: &StepContext, names: &[String], first: i64) -> Result<(), StepFailure> {
    let projects = ctx.host.projects().map_err(steps::failure)?;
    projects
        .with_project(ctx.job.project_id, |_, dir| {
            let files = ScriptFiles::new(dir);
            let mut stored = files
                .read_script()?
                .ok_or_else(|| AppError::not_found("this project has no script yet"))?;
            append_members(&mut stored, names, first);
            files.write_script(&stored)
        })
        .map_err(steps::failure)
}

fn append_members(stored: &mut ScriptFile, names: &[String], first: i64) {
    let target = match stored.cast.as_mut() {
        Some(cast) => cast,
        None => &mut stored.extra_cast,
    };
    let fresh: Vec<&String> = names
        .iter()
        .filter(|name| !target.iter().any(|member| same_name(&member.name, name)))
        .collect();
    for (offset, name) in fresh.into_iter().enumerate() {
        target.push(extra_member(name, first + offset as i64));
    }
}

fn extra_member(name: &str, index: i64) -> CastMember {
    let suffix: String = Uuid::new_v4()
        .simple()
        .to_string()
        .chars()
        .take(MEMBER_ID_LENGTH)
        .collect();
    CastMember {
        id: format!("{MEMBER_ID_PREFIX}{suffix}"),
        name: name.to_string(),
        kind: EXTRA_KIND.to_string(),
        c: index,
    }
}

fn script_blocks(draft: Vec<DraftBlock>, cast: &[CastMember], job: &StepJob) -> Vec<ScriptBlock> {
    draft
        .into_iter()
        .filter_map(|block| script_block(block, cast, job.narration))
        .filter(|block| is_wanted(block, job))
        .collect()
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

fn script_block(
    draft: DraftBlock,
    cast: &[CastMember],
    narration: Narration,
) -> Option<ScriptBlock> {
    let kind = block_kind(&draft, narration);
    let text = draft.text.as_deref().unwrap_or_default().trim().to_string();
    if text.is_empty() && kind != PAUSE_TYPE {
        return None;
    }
    let who = if kind == DIALOGUE_TYPE {
        find_member(cast, draft.who()).map(|member| member.id.clone())
    } else {
        None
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
        who: who.unwrap_or_default(),
        ms,
        ..block_template()
    })
}

fn script_output(saved: &ScriptUnit, source_words: usize, session: &str) -> StepOutput {
    let blocks = blocks_of(saved);
    let words = spoken_words(blocks);
    StepOutput {
        summary: format!("Script {} block, {} từ", blocks.len(), thousands(words)),
        reference: json!({
            "unitId": saved.id,
            "blocks": blocks.len(),
            "words": words,
            "session": session,
            "sourceWords": source_words,
        }),
    }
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
