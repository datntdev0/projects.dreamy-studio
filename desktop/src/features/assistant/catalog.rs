pub const SKILL_PREFIX: &str = "dreamy-";
pub const MCP_SKILL: &str = "dreamy-mcp";

pub fn mcp_skill(cli_id: &str) -> Option<&'static str> {
    match cli_id {
        "claude" => Some(include_str!("skills/mcp.claude.md")),
        "codex" => Some(include_str!("skills/mcp.codex.md")),
        _ => None,
    }
}
