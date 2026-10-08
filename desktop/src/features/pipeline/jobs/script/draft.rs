use crate::features::pipeline::jobs::script::source::ChapterSource;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::preproduction::scripting::candidates::Candidate;
use crate::features::preproduction::scripting::commit::ChapterDraft;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::review::block_template;
use crate::features::production::audiobook::rules::DIALOGUE_TYPE;
use serde::Deserialize;
use serde::Serialize;

const SCRIPT_PROMPT: &str = include_str!("prompt.md");
const CAST_SECTION: &str = include_str!("cast.md");
const RETRY_PROMPT: &str = include_str!("retry.md");
const FEEDBACK_TITLE: &str = "## Problems found in the previous attempt (fix them)";
const QUOTE_WORDS: usize = 12;
pub const BLOCK_TARGET_PREFIX: &str = "block:";
const SETTING_ON: &str = "on";
const SETTING_OFF: &str = "off";
pub const NARRATION_TYPE: &str = "narration";
pub const HEADING_TYPE: &str = "heading";
const PAUSE_TYPE: &str = "pause";
const PAUSE_MS_MIN: i64 = 600;
const PAUSE_MS_MAX: i64 = 1500;
const TEMP_ID_PREFIX: &str = "tmp";
const DEFAULT_ATTEMPTS: u32 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Voicing {
    Narrator,
    Cast,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptSettings {
    #[serde(rename = "narration")]
    pub voicing: Voicing,
    pub heading: bool,
    pub pause: bool,
    #[serde(default = "default_attempts")]
    pub max_attempts: u32,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Revision {
    pub session: String,
    pub feedback: Vec<PipelineIssue>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Draft {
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

impl Voicing {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Narrator => "narrator",
            Self::Cast => "cast",
        }
    }
}

impl DraftBlock {
    fn kind(&self, voicing: Voicing) -> String {
        let kind = self
            .kind
            .as_deref()
            .unwrap_or_default()
            .trim()
            .to_lowercase();
        if voicing == Voicing::Narrator && kind == DIALOGUE_TYPE {
            NARRATION_TYPE.to_string()
        } else {
            kind
        }
    }

    fn who(&self) -> &str {
        self.who.as_deref().unwrap_or_default().trim()
    }
}

fn default_attempts() -> u32 {
    DEFAULT_ATTEMPTS
}

pub fn script_prompt(
    rules: &str,
    settings: ScriptSettings,
    chapter: &ChapterSource,
    candidates: &[Candidate],
    feedback: &[PipelineIssue],
) -> String {
    SCRIPT_PROMPT
        .replace("{{SKILL}}", rules)
        .replace("{{CAST}}", &cast_section(settings.voicing, candidates))
        .replace("{{VOICING}}", settings.voicing.as_str())
        .replace("{{HEADING}}", setting(settings.heading))
        .replace("{{PAUSE}}", setting(settings.pause))
        .replace("{{LANGUAGE}}", &chapter.language())
        .replace("{{FEEDBACK}}", &feedback_text(feedback))
        .replace("{{TITLE}}", &chapter.title)
        .replace("{{SOURCE}}", &chapter.numbered())
}

pub fn chapter_draft(
    draft: Draft,
    candidates: Vec<Candidate>,
    settings: ScriptSettings,
) -> ChapterDraft {
    ChapterDraft {
        blocks: script_blocks(draft.blocks, settings),
        new_cast: declared_names(&draft.new_cast, settings.voicing),
        candidates,
    }
}

fn setting(enabled: bool) -> &'static str {
    if enabled { SETTING_ON } else { SETTING_OFF }
}

fn cast_section(voicing: Voicing, candidates: &[Candidate]) -> String {
    match voicing {
        Voicing::Narrator => String::new(),
        Voicing::Cast => CAST_SECTION.replace("{{CAST}}", &candidate_lines(candidates)),
    }
}

fn candidate_lines(candidates: &[Candidate]) -> String {
    candidates
        .iter()
        .map(Candidate::line)
        .collect::<Vec<_>>()
        .join("\n")
}

fn declared_names(members: &[DraftMember], voicing: Voicing) -> Vec<String> {
    if voicing == Voicing::Narrator {
        return Vec::new();
    }
    members
        .iter()
        .map(|member| member.name.as_deref().unwrap_or_default().trim())
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .collect()
}

fn script_blocks(draft: Vec<DraftBlock>, settings: ScriptSettings) -> Vec<ScriptBlock> {
    let mut blocks: Vec<ScriptBlock> = draft
        .into_iter()
        .filter_map(|block| script_block(block, settings.voicing))
        .filter(|block| is_wanted(block, settings))
        .collect();
    for (index, block) in blocks.iter_mut().enumerate() {
        block.id = format!("{TEMP_ID_PREFIX}{}", index + 1);
    }
    blocks
}

fn is_wanted(block: &ScriptBlock, settings: ScriptSettings) -> bool {
    match block.kind.as_str() {
        HEADING_TYPE => settings.heading,
        PAUSE_TYPE => settings.pause,
        _ => true,
    }
}

fn script_block(draft: DraftBlock, voicing: Voicing) -> Option<ScriptBlock> {
    let kind = draft.kind(voicing);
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

pub fn retry_prompt(feedback: &[PipelineIssue], blocks: &[ScriptBlock]) -> String {
    let quoted: Vec<PipelineIssue> = feedback
        .iter()
        .map(|issue| quoted_issue(issue, blocks))
        .collect();
    RETRY_PROMPT.replace("{{FEEDBACK}}", &feedback_text(&quoted))
}

pub fn script_lines(blocks: &[ScriptBlock], cast: &[CastMember]) -> String {
    blocks
        .iter()
        .map(|block| script_line(block, cast))
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn block_target(id: &str) -> Option<String> {
    Some(format!("{BLOCK_TARGET_PREFIX}{id}"))
}

fn feedback_text(feedback: &[PipelineIssue]) -> String {
    if feedback.is_empty() {
        return String::new();
    }
    let lines: Vec<String> = feedback.iter().map(issue_line).collect();
    format!("{FEEDBACK_TITLE}\n{}\n", lines.join("\n"))
}

fn issue_line(issue: &PipelineIssue) -> String {
    match &issue.target {
        Some(target) => format!("- [{target}] {}", issue.message),
        None => format!("- {}", issue.message),
    }
}

fn quoted_issue(issue: &PipelineIssue, blocks: &[ScriptBlock]) -> PipelineIssue {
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
