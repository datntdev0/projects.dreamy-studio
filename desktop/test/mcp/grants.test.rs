use super::*;
use crate::mcp::contract::McpScopeKind;
use crate::testing::mcp::RecordingSink;
use crate::testing::mcp::novel_scope;
use crate::testing::mcp::project_scope;

fn grant(workspace: &str, scope: McpScope) -> Grant {
    Grant {
        workspace: workspace.to_string(),
        scope,
        sink: RecordingSink::new(),
    }
}

mod mcp_grants {
    use super::*;

    #[test]
    fn issues_a_distinct_token_for_every_grant() {
        let grants = McpGrants::new();

        let first = grants.issue(grant("w", novel_scope(1)));
        let second = grants.issue(grant("w", novel_scope(1)));

        assert_ne!(first, second);
        assert!(!first.is_empty());
    }

    #[test]
    fn returns_the_grant_behind_a_token() {
        let grants = McpGrants::new();
        let token = grants.issue(grant("C:/workspace", project_scope(7)));

        let found = grants.get(&token).unwrap();

        assert_eq!(found.workspace, "C:/workspace");
        assert_eq!(found.scope.kind, McpScopeKind::Project);
        assert_eq!(found.scope.project_id, Some(7));
    }

    #[test]
    fn knows_nothing_about_an_unissued_token() {
        let grants = McpGrants::new();
        grants.issue(grant("w", novel_scope(1)));

        assert!(grants.get("not-a-token").is_none());
    }

    #[test]
    fn forgets_a_revoked_token_and_keeps_the_others() {
        let grants = McpGrants::new();
        let revoked = grants.issue(grant("w", novel_scope(1)));
        let kept = grants.issue(grant("w", novel_scope(2)));

        grants.revoke(&revoked);

        assert!(grants.get(&revoked).is_none());
        assert!(grants.get(&kept).is_some());
    }

    #[test]
    fn shares_its_tokens_with_a_clone() {
        let grants = McpGrants::new();
        let copy = grants.clone();

        let token = copy.issue(grant("w", novel_scope(1)));

        assert!(grants.get(&token).is_some());
        grants.revoke(&token);
        assert!(copy.get(&token).is_none());
    }
}
