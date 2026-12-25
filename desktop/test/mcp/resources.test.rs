use super::*;
use crate::testing::mcp::novel_scope;
use crate::testing::mcp::project_scope;
use crate::testing::mcp::workspace_scope;

fn uris_of(resources: &Value) -> Vec<String> {
    resources
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["uri"].as_str().unwrap().to_string())
        .collect()
}

mod mcp_resources {
    use super::*;

    #[test]
    fn lists_every_toolset_guide_outside_a_novel_scope() {
        for scope in [workspace_scope(), project_scope(1)] {
            let uris = uris_of(&list(&scope));

            assert_eq!(
                uris,
                [
                    "dreamy://skills/novel",
                    "dreamy://skills/novel-dictionary",
                    "dreamy://skills/project",
                    "dreamy://skills/project-scripting",
                    "dreamy://skills/project-lookbook",
                    "dreamy://skills/project-storybook",
                ]
            );
        }
    }

    #[test]
    fn lists_only_the_novel_guide_in_a_novel_scope() {
        let uris = uris_of(&list(&novel_scope(1)));

        assert_eq!(
            uris,
            ["dreamy://skills/novel", "dreamy://skills/novel-dictionary"]
        );
    }

    #[test]
    fn describes_a_resource_as_markdown() {
        let listed = list(&workspace_scope());

        let first = &listed[0];
        assert_eq!(first["name"], "novel");
        assert_eq!(first["mimeType"], "text/markdown");
        assert!(!first["title"].as_str().unwrap().is_empty());
        assert!(!first["description"].as_str().unwrap().is_empty());
    }

    #[test]
    fn reads_the_guide_of_a_listed_resource() {
        let contents = read(&workspace_scope(), "dreamy://skills/project-scripting").unwrap();

        assert_eq!(contents[0]["uri"], "dreamy://skills/project-scripting");
        assert_eq!(contents[0]["mimeType"], "text/markdown");
        assert!(
            contents[0]["text"]
                .as_str()
                .unwrap()
                .contains("diff_project_scripting")
        );
    }

    #[test]
    fn hides_a_project_guide_from_a_novel_scope() {
        let hidden = read(&novel_scope(1), "dreamy://skills/project");

        assert!(hidden.is_none());
        assert!(read(&novel_scope(1), "dreamy://skills/novel").is_some());
    }

    #[test]
    fn knows_nothing_about_an_unlisted_guide() {
        assert!(read(&workspace_scope(), "dreamy://skills/audio").is_none());
        assert!(read(&workspace_scope(), "novel").is_none());
    }
}
