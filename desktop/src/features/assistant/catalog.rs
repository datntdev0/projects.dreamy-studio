use serde::Deserialize;
use serde::Serialize;

pub const SKILL_PREFIX: &str = "dreamy-";
pub const MCP_SKILL: &str = "dreamy-mcp";
pub const SCRIPTING_SKILL: &str = "dreamy-chapter-scripting";
pub const LOOKBOOK_SKILL: &str = "dreamy-lookbook-description";
pub const STORYBOOK_SKILL: &str = "dreamy-storybook-beats";
pub const DICTIONARY_SKILL: &str = "dreamy-novel-dictionary";
pub const EDITABLE_SKILLS: [&str; 4] = [
    SCRIPTING_SKILL,
    LOOKBOOK_SKILL,
    STORYBOOK_SKILL,
    DICTIONARY_SKILL,
];
const SKILL_NAMES: [&str; 5] = [
    MCP_SKILL,
    SCRIPTING_SKILL,
    LOOKBOOK_SKILL,
    STORYBOOK_SKILL,
    DICTIONARY_SKILL,
];
const SCRIPTING_DESCRIPTION: &str = "How to adapt one chapter of a novel into an audiobook script: faithfulness, block types and sizes, narrator or character voicing. Use it only for a script whose preset is audiobook, never for film, storybook or free scripts. Use it before writing, rewriting, splitting, merging or fixing the blocks of a chapter script (viết, viết lại, sửa kịch bản chương, tách gộp block, lời thoại, audiobook).";
const SCRIPTING_CONTENT: &str = include_str!("skills/chapter-scripting.md");
const LOOKBOOK_DESCRIPTION: &str = "How to write the descriptions of a lookbook entry and its variants (characters, locations, artifacts): the permanent base look, outfits and looks, length and fit with the story world. Use it before writing, rewriting, randomizing or fixing a lookbook description (viết, sửa, random mô tả lookbook, nhân vật, trang phục, bối cảnh, đạo cụ).";
const LOOKBOOK_CONTENT: &str = include_str!("skills/lookbook-description.md");
const STORYBOOK_DESCRIPTION: &str = "How to cut the finished audio of a chapter into storybook beats and write the illustration of each beat: beat length and coverage, shot, characters, location, lookbook variants and the picture prompt. Use it before writing, regrouping or fixing the beats or picture prompts of a storybook chapter (chia beat, sửa beat, prompt minh hoạ, khung hình, storybook, truyện tranh).";
const STORYBOOK_CONTENT: &str = include_str!("skills/storybook-beats.md");
const DICTIONARY_DESCRIPTION: &str = "How to choose the names and terms of a novel for its translation dictionary and how to translate them: what to keep or drop, entry types, word order of names, titles and places, notes for aliases. Use it before finding, adding, renaming or fixing dictionary entries (tìm thuật ngữ, từ điển dịch, tên riêng, địa danh, chức danh, sửa mục từ điển).";
const DICTIONARY_CONTENT: &str = include_str!("skills/novel-dictionary.md");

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
    let (description, content) = match name {
        SCRIPTING_SKILL => (SCRIPTING_DESCRIPTION, SCRIPTING_CONTENT),
        LOOKBOOK_SKILL => (LOOKBOOK_DESCRIPTION, LOOKBOOK_CONTENT),
        STORYBOOK_SKILL => (STORYBOOK_DESCRIPTION, STORYBOOK_CONTENT),
        DICTIONARY_SKILL => (DICTIONARY_DESCRIPTION, DICTIONARY_CONTENT),
        _ => return None,
    };
    Some(SkillText {
        description: description.to_string(),
        content: content.trim().to_string(),
    })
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
