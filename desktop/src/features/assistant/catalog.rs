pub const SKILL_PREFIX: &str = "dreamy-";
pub const MCP_SKILL: &str = "dreamy-mcp";
pub const SCRIPTING_SKILL: &str = "dreamy-chapter-scripting";
const SKILL_NAMES: [&str; 2] = [MCP_SKILL, SCRIPTING_SKILL];
const SCRIPTING_SKILL_FILE: &str = include_str!("skills/chapter-scripting.md");
const FRONTMATTER_FENCE: &str = "---\n";

pub struct Skill {
    pub name: &'static str,
    pub content: &'static str,
}

pub fn assistant_skills(cli_id: &str) -> Vec<Skill> {
    let Some(mcp) = mcp_skill(cli_id) else {
        return Vec::new();
    };
    vec![
        Skill {
            name: MCP_SKILL,
            content: mcp,
        },
        Skill {
            name: SCRIPTING_SKILL,
            content: SCRIPTING_SKILL_FILE,
        },
    ]
}

pub fn is_known_skill(name: &str) -> bool {
    SKILL_NAMES.contains(&name)
}

pub fn scripting_rules() -> &'static str {
    skill_body(SCRIPTING_SKILL_FILE)
}

fn mcp_skill(cli_id: &str) -> Option<&'static str> {
    match cli_id {
        "claude" => Some(include_str!("skills/mcp.claude.md")),
        "codex" => Some(include_str!("skills/mcp.codex.md")),
        _ => None,
    }
}

fn skill_body(skill: &str) -> &str {
    skill
        .strip_prefix(FRONTMATTER_FENCE)
        .and_then(|rest| rest.split_once(FRONTMATTER_FENCE))
        .map_or(skill, |(_, body)| body)
        .trim()
}
