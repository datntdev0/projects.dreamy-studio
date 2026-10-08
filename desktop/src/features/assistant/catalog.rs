use serde::Deserialize;
use serde::Serialize;

pub const SKILL_PREFIX: &str = "dreamy-";
pub const MCP_SKILL: &str = "dreamy-mcp";
pub const SCRIPTING_SKILL: &str = "dreamy-chapter-scripting";
pub const EDITABLE_SKILLS: [&str; 1] = [SCRIPTING_SKILL];
const SKILL_NAMES: [&str; 2] = [MCP_SKILL, SCRIPTING_SKILL];
const SCRIPTING_DESCRIPTION: &str = "How to adapt one chapter of a novel into an audiobook script: faithfulness, block types and sizes, narrator or character voicing. Use it before writing, rewriting, splitting, merging or fixing the blocks of a chapter script (viết, viết lại, sửa kịch bản chương, tách gộp block, lời thoại, audiobook).";
const SCRIPTING_CONTENT: &str = include_str!("skills/chapter-scripting.md");

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillText {
    pub description: String,
    pub content: String,
}

pub struct Skill {
    pub name: &'static str,
    pub file: String,
}

pub fn is_known_skill(name: &str) -> bool {
    SKILL_NAMES.contains(&name)
}

pub fn default_skill(name: &str) -> Option<SkillText> {
    match name {
        SCRIPTING_SKILL => Some(SkillText {
            description: SCRIPTING_DESCRIPTION.to_string(),
            content: SCRIPTING_CONTENT.trim().to_string(),
        }),
        _ => None,
    }
}

pub fn mcp_skill(cli_id: &str) -> Option<&'static str> {
    match cli_id {
        "claude" => Some(include_str!("skills/mcp.claude.md")),
        "codex" => Some(include_str!("skills/mcp.codex.md")),
        _ => None,
    }
}

pub fn skill_file(name: &str, text: &SkillText) -> String {
    let description = serde_json::to_string(&text.description).unwrap_or_default();
    format!(
        "---\nname: {name}\ndescription: {description}\n---\n\n{}\n",
        text.content.trim()
    )
}
