use super::*;
use crate::features::novel::knowledge::merge::entity_id;
use crate::mcp::contract::ActionProposal;
use crate::mcp::contract::McpScopeKind;
use crate::testing::analyzer::Draft;
use crate::testing::analyzer::Entity;
use crate::testing::analyzer::Link;
use crate::testing::analyzer::Script;
use crate::testing::analyzer::ScriptedAnalyzer;
use crate::testing::analyzer::analysis_request;
use crate::testing::host::CommandHost;
use crate::testing::lookbook::book_json;
use crate::testing::lookbook::entry_json;
use crate::testing::lookbook::lookbook_project;
use crate::testing::lookbook::read_book_file;
use crate::testing::lookbook::save_book;
use crate::testing::lookbook::variant_json;
use crate::testing::mcp::novel_scope;
use crate::testing::mcp::project_scope;
use crate::testing::mcp::run_tool;
use crate::testing::mcp::run_tool_json;
use crate::testing::mcp::workspace_scope;
use crate::testing::novels::CHAPTER_CONTENT;
use crate::testing::novels::CHAPTER_TITLE;
use crate::testing::novels::chapter_id_at;
use crate::testing::novels::chapters_of;
use crate::testing::novels::import_chapters;
use crate::testing::novels::import_translated_mockup;
use crate::testing::novels::novel_id_of;
use crate::testing::novels::workspace_host;
use crate::testing::projects::create_novel;
use crate::testing::projects::create_project;
use crate::testing::projects::create_project_for;
use crate::testing::projects::project_id_of;
use crate::testing::projects::project_named;
use crate::testing::scripting::audiobook_script;
use crate::testing::scripting::block_json;
use crate::testing::scripting::chapter_unit;
use crate::testing::scripting::create_script;
use crate::testing::scripting::project_with_chapters;
use crate::testing::scripting::read_unit_file;
use serde_json::json;

const ALL_TOOLS: [&str; 14] = [
    "read_novel",
    "read_novel_chapter",
    "read_novel_knowledge",
    "search_novel",
    "read_novel_dictionary",
    "scan_novel_terms",
    "diff_novel_dictionary",
    "read_project",
    "read_project_scripting",
    "diff_project_scripting",
    "read_project_lookbook",
    "diff_project_lookbook",
    "read_project_storybook",
    "diff_project_storybook",
];
const CHAPTERS: [(&str, &str); 2] = [
    ("One", "alpha one\nalpha two\nalpha three"),
    ("Two", "beta one"),
];

struct World {
    host: CommandHost,
    novel_id: i64,
}

impl World {
    fn fail(&self, scope: &McpScope, name: &str, args: Value) -> String {
        run_tool(&self.host, scope, name, args).unwrap_err()
    }

    fn read(&self, name: &str, args: Value) -> Value {
        run_tool_json(&self.host, &workspace_scope(), name, args)
    }
}

fn alpha_world() -> World {
    let (host, _folder) = workspace_host();
    let novel_id = novel_id_of(&import_chapters(&host, &CHAPTERS));
    World { host, novel_id }
}

fn analyzed_world() -> World {
    let (host, _folder) = workspace_host();
    let draft = Draft::entities(vec![
        Entity::new("persona", "Aria").aliases(&["Ghost"]),
        Entity::new("persona", "Boris"),
        Entity::new("character", "Cora"),
    ])
    .with_links(vec![Link::new("persona_of", "Aria", Some("Cora"))]);
    host.manage_analysis(ScriptedAnalyzer::new(Script::Fixed(draft)));
    let novel_id = novel_id_of(&import_chapters(&host, &CHAPTERS));
    let first = chapter_id_at(&chapters_of(&host, novel_id), 0);
    let run = host.run_pipeline(analysis_request(novel_id, "src", &[&[first.as_str()]]));
    assert_eq!(
        run.events.last().unwrap()["pipeline"]["status"],
        "completed"
    );
    World { host, novel_id }
}

fn full_block(id: &str, kind: &str, text: &str, who: &str) -> Value {
    let mut block = block_json(id, kind, text, who);
    block["shot"] = json!("WIDE");
    block["time"] = json!("MORNING");
    block
}

fn definition_names(scope: &McpScope) -> Vec<String> {
    definitions(scope)
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap().to_string())
        .collect()
}

fn error_messages(output: &Value) -> Vec<String> {
    output["errors"]
        .as_array()
        .unwrap()
        .iter()
        .map(|issue| issue["error"].as_str().unwrap().to_string())
        .collect()
}

fn numbered_chapters(count: usize) -> Vec<(String, String)> {
    (1..=count)
        .map(|number| (format!("Chapter {number}"), format!("body {number}")))
        .collect()
}

fn proposals_of(output: &ToolOutput) -> Vec<&ActionProposal> {
    output
        .effects
        .iter()
        .map(|effect| match effect {
            ToolEffect::Proposal(proposal) => proposal,
        })
        .collect()
}

mod mcp_scope {
    use super::*;

    #[test]
    fn offers_every_tool_to_a_workspace_and_a_project() {
        for scope in [workspace_scope(), project_scope(1)] {
            assert_eq!(definition_names(&scope), ALL_TOOLS);
            assert_eq!(toolsets(&scope).len(), 6);
        }
    }

    #[test]
    fn offers_only_the_novel_tools_to_a_novel_scope() {
        let scope = novel_scope(1);

        assert_eq!(definition_names(&scope), ALL_TOOLS[..7]);
        let names: Vec<&str> = toolsets(&scope).iter().map(|set| set.name).collect();
        assert_eq!(names, ["novel", "novel-dictionary"]);
    }

    #[test]
    fn rejects_an_unknown_tool() {
        let world = alpha_world();

        let error = world.fail(&workspace_scope(), "drop_novel", json!({}));

        assert_eq!(error, "unknown tool 'drop_novel'");
    }

    #[test]
    fn rejects_a_project_tool_in_a_novel_scope() {
        let world = alpha_world();

        for name in [
            "read_project",
            "read_project_scripting",
            "diff_project_lookbook",
        ] {
            let error = world.fail(&novel_scope(world.novel_id), name, json!({}));

            assert_eq!(
                error,
                format!("tool '{name}' is not available in this scope")
            );
        }
    }

    #[test]
    fn lists_the_novels_when_read_novel_has_no_id() {
        let world = alpha_world();

        for args in [json!({}), json!({ "novelId": null })] {
            let listed = world.read("read_novel", args);

            assert_eq!(listed.as_array().unwrap().len(), 1);
            assert_eq!(listed[0]["novelId"], world.novel_id);
        }
    }

    #[test]
    fn reads_one_novel_when_read_novel_has_an_id() {
        let world = alpha_world();

        let novel = world.read("read_novel", json!({ "novelId": world.novel_id }));

        assert_eq!(novel["chapterCount"], 2);
    }

    #[test]
    fn lists_the_projects_when_read_project_has_no_id() {
        let world = alpha_world();
        create_project(&world.host, "First");

        let listed = world.read("read_project", json!({}));

        assert_eq!(listed.as_array().unwrap().len(), 1);
        assert_eq!(listed[0]["name"], "First");
    }

    #[test]
    fn limits_a_novel_scope_to_its_novel() {
        let world = alpha_world();
        let other = novel_id_of(&create_novel(&world.host, "ZH"));
        let scope = novel_scope(world.novel_id);

        let listed = run_tool_json(&world.host, &scope, "read_novel", json!({}));

        assert_eq!(listed.as_array().unwrap().len(), 1);
        let error = world.fail(&scope, "read_novel", json!({ "novelId": other }));
        assert_eq!(error, format!("novel {other} is outside the current scope"));
    }

    #[test]
    fn lets_a_workspace_scope_read_every_novel() {
        let world = alpha_world();
        let other = novel_id_of(&create_novel(&world.host, "ZH"));

        let listed = world.read("read_novel", json!({}));

        assert_eq!(listed.as_array().unwrap().len(), 2);
        let novel = world.read("read_novel", json!({ "novelId": other }));
        assert_eq!(novel["novelId"], other);
    }

    #[test]
    fn reports_a_novel_that_does_not_exist() {
        let world = alpha_world();

        let error = world.fail(&workspace_scope(), "read_novel", json!({ "novelId": 404 }));

        assert_eq!(error, "novel 404 not found");
    }

    #[test]
    fn limits_a_project_scope_to_the_linked_novel() {
        let world = alpha_world();
        let other = novel_id_of(&create_novel(&world.host, "ZH"));
        let project_id = project_id_of(&create_project_for(&world.host, "Linked", world.novel_id));
        let scope = project_scope(project_id);

        let listed = run_tool_json(&world.host, &scope, "read_novel", json!({}));

        assert_eq!(listed.as_array().unwrap().len(), 1);
        assert_eq!(listed[0]["novelId"], world.novel_id);
        let error = world.fail(&scope, "read_novel", json!({ "novelId": other }));
        assert_eq!(error, format!("novel {other} is outside the current scope"));
    }

    #[test]
    fn refuses_novel_tools_to_a_project_without_a_novel() {
        let world = alpha_world();
        let project_id = project_id_of(&create_project(&world.host, "Loose"));

        let error = world.fail(&project_scope(project_id), "read_novel", json!({}));

        assert_eq!(error, "the project has no linked novel");
    }

    #[test]
    fn limits_a_project_scope_to_its_own_project() {
        let world = alpha_world();
        let own = project_id_of(&create_project(&world.host, "Own"));
        let other = project_id_of(&create_project(&world.host, "Other"));
        let scope = project_scope(own);

        let listed = run_tool_json(&world.host, &scope, "read_project", json!({}));

        assert_eq!(listed.as_array().unwrap().len(), 1);
        assert_eq!(listed[0]["projectId"], own);
        let error = world.fail(&scope, "read_project", json!({ "projectId": other }));
        assert_eq!(
            error,
            format!("project {other} is outside the current scope")
        );
    }

    #[test]
    fn fails_a_project_scope_without_a_project_id() {
        let world = alpha_world();
        let scope = McpScope {
            kind: McpScopeKind::Project,
            novel_id: None,
            project_id: None,
        };

        let error = world.fail(&scope, "read_project", json!({}));

        assert_eq!(error, "the project scope has no project id");
    }

    #[test]
    fn reports_a_missing_or_mistyped_argument() {
        let world = alpha_world();
        let scope = workspace_scope();
        let id = world.novel_id;

        assert_eq!(
            world.fail(&scope, "read_novel_chapter", json!({ "novelId": id })),
            "missing integer argument 'chapter'"
        );
        assert_eq!(
            world.fail(&scope, "search_novel", json!({ "novelId": id })),
            "missing string argument 'query'"
        );
        assert_eq!(
            world.fail(&scope, "read_novel", json!({ "novelId": "one" })),
            "argument 'novelId' must be an integer"
        );
        assert_eq!(
            world.fail(&scope, "search_novel", json!({ "novelId": id, "query": 5 })),
            "argument 'query' must be a string"
        );
    }
}

mod mcp_paging {
    use super::*;
    use crate::mcp::tools::helpers::paging::next_offset;
    use crate::mcp::tools::helpers::paging::next_position;
    use crate::mcp::tools::helpers::paging::offset_limit;
    use crate::mcp::tools::helpers::paging::page_bounds;

    #[test]
    fn returns_an_empty_page_for_nothing() {
        assert_eq!(page_bounds(0, None, None), (1, 0));
        assert_eq!(page_bounds(0, Some(5), Some(9)), (1, 0));
    }

    #[test]
    fn covers_everything_by_default() {
        assert_eq!(page_bounds(10, None, None), (1, 10));
    }

    #[test]
    fn clamps_the_bounds_into_the_total() {
        assert_eq!(page_bounds(10, Some(-4), Some(99)), (1, 10));
        assert_eq!(page_bounds(10, Some(99), None), (10, 10));
        assert_eq!(page_bounds(10, Some(6), Some(2)), (6, 6));
    }

    #[test]
    fn caps_a_page_at_two_hundred_positions() {
        assert_eq!(page_bounds(500, None, None), (1, 200));
        assert_eq!(page_bounds(500, Some(250), None), (250, 449));
    }

    #[test]
    fn points_at_the_next_position_when_more_remain() {
        assert_eq!(next_position(3, 10), json!(4));
        assert_eq!(next_position(10, 10), Value::Null);
        assert_eq!(next_offset(3, 10), json!(3));
        assert_eq!(next_offset(10, 10), Value::Null);
    }

    #[test]
    fn defaults_and_clamps_the_offset_and_the_limit() {
        assert_eq!(offset_limit(&json!({}), 20, 100).unwrap(), (0, 20));
        let wild = json!({ "offset": -5, "limit": 1000 });
        assert_eq!(offset_limit(&wild, 20, 100).unwrap(), (0, 100));
        let tiny = json!({ "offset": 7, "limit": 0 });
        assert_eq!(offset_limit(&tiny, 20, 100).unwrap(), (7, 1));
    }
}

mod mcp_novel {
    use super::*;

    #[test]
    fn lists_the_novels_with_their_counts() {
        let world = alpha_world();

        let listed = world.read("read_novel", json!({}));

        let novel = &listed[0];
        assert_eq!(novel["chapterCount"], 2);
        assert_eq!(novel["lang"], "ZH");
        assert!(novel["title"].is_string());
        assert!(novel["tags"].is_array());
    }

    #[test]
    fn outlines_the_chapters_of_a_novel() {
        let world = alpha_world();

        let novel = world.read("read_novel", json!({ "novelId": world.novel_id }));

        assert_eq!(novel["next"], Value::Null);
        let titles: Vec<&Value> = novel["chapters"]
            .as_array()
            .unwrap()
            .iter()
            .map(|chapter| &chapter["title"])
            .collect();
        assert_eq!(titles, [&json!("One"), &json!("Two")]);
        assert_eq!(novel["chapters"][1]["chapter"], 2);
    }

    #[test]
    fn pages_the_outline_fifty_chapters_at_a_time() {
        let (host, _folder) = workspace_host();
        let chapters = numbered_chapters(55);
        let borrowed: Vec<(&str, &str)> = chapters
            .iter()
            .map(|(title, body)| (title.as_str(), body.as_str()))
            .collect();
        let novel_id = novel_id_of(&import_chapters(&host, &borrowed));
        let scope = workspace_scope();

        let first = run_tool_json(&host, &scope, "read_novel", json!({ "novelId": novel_id }));
        let rest = run_tool_json(
            &host,
            &scope,
            "read_novel",
            json!({ "novelId": novel_id, "from": 51 }),
        );
        let window = run_tool_json(
            &host,
            &scope,
            "read_novel",
            json!({ "novelId": novel_id, "from": 10, "to": 12 }),
        );

        assert_eq!(first["chapters"].as_array().unwrap().len(), 50);
        assert_eq!(first["next"], 51);
        assert_eq!(first["chapterCount"], 55);
        assert_eq!(rest["chapters"].as_array().unwrap().len(), 5);
        assert_eq!(rest["next"], Value::Null);
        assert_eq!(window["chapters"].as_array().unwrap().len(), 3);
        assert_eq!(window["chapters"][0]["chapter"], 10);
    }

    #[test]
    fn reports_which_chapters_are_translated() {
        let (host, _folder) = workspace_host();
        let summary = import_translated_mockup(&host, &[(CHAPTER_TITLE, CHAPTER_CONTENT)]);

        let novel = run_tool_json(
            &host,
            &workspace_scope(),
            "read_novel",
            json!({ "novelId": novel_id_of(&summary) }),
        );

        assert_eq!(
            novel["translation"]["EN"],
            json!({ "count": 1, "chapters": "1" })
        );
        assert_eq!(
            novel["translation"]["VI"],
            json!({ "count": 1, "chapters": "1" })
        );
        assert_eq!(
            novel["analysis"]["src"],
            json!({ "count": 0, "chapters": "" })
        );
    }
}

mod mcp_chapter {
    use super::*;

    fn read(world: &World, args: Value) -> Value {
        let mut full = json!({ "novelId": world.novel_id, "chapter": 1 });
        for (key, value) in args.as_object().unwrap() {
            full[key] = value.clone();
        }
        world.read("read_novel_chapter", full)
    }

    #[test]
    fn reads_every_paragraph_of_a_chapter() {
        let world = alpha_world();

        let chapter = read(&world, json!({}));

        assert_eq!(chapter["lang"], "src");
        assert_eq!(chapter["title"], "One");
        assert_eq!(chapter["total"], 3);
        assert_eq!(
            (chapter["from"].clone(), chapter["to"].clone()),
            (json!(1), json!(3))
        );
        assert_eq!(
            chapter["paragraphs"][1],
            json!({ "p": 2, "text": "alpha two" })
        );
        assert_eq!(chapter["next"], Value::Null);
    }

    #[test]
    fn pages_the_paragraphs_with_from_and_to() {
        let world = alpha_world();

        let page = read(&world, json!({ "from": 1, "to": 2 }));
        let tail = read(&world, json!({ "from": 3 }));

        assert_eq!(page["paragraphs"].as_array().unwrap().len(), 2);
        assert_eq!(page["next"], 3);
        assert_eq!(tail["paragraphs"][0]["text"], "alpha three");
        assert_eq!(tail["next"], Value::Null);
    }

    #[test]
    fn clamps_a_range_outside_the_chapter() {
        let world = alpha_world();

        let wide = read(&world, json!({ "from": 0, "to": 99 }));
        let beyond = read(&world, json!({ "from": 40 }));

        assert_eq!(
            (wide["from"].clone(), wide["to"].clone()),
            (json!(1), json!(3))
        );
        assert_eq!(beyond["paragraphs"].as_array().unwrap().len(), 1);
        assert_eq!(beyond["from"], 3);
    }

    #[test]
    fn reads_a_translated_chapter_with_its_title() {
        let (host, _folder) = workspace_host();
        let summary = import_translated_mockup(&host, &[(CHAPTER_TITLE, CHAPTER_CONTENT)]);
        let args = json!({ "novelId": novel_id_of(&summary), "chapter": 1, "lang": "EN" });

        let chapter = run_tool_json(&host, &workspace_scope(), "read_novel_chapter", args);

        assert_eq!(chapter["lang"], "EN");
        assert_eq!(chapter["title"], "This is chapter 1");
        assert_eq!(
            chapter["paragraphs"][0]["text"],
            "this is chapter 1 content"
        );
    }

    #[test]
    fn reports_a_chapter_without_a_translation() {
        let world = alpha_world();

        let error = world.fail(
            &workspace_scope(),
            "read_novel_chapter",
            json!({ "novelId": world.novel_id, "chapter": 1, "lang": "VI" }),
        );

        assert_eq!(error, "chapter 1 has no VI translation yet");
    }

    #[test]
    fn rejects_an_unsupported_language() {
        let world = alpha_world();

        let error = world.fail(
            &workspace_scope(),
            "read_novel_chapter",
            json!({ "novelId": world.novel_id, "chapter": 1, "lang": "FR" }),
        );

        assert_eq!(error, "unsupported lang 'FR'; use src, VI or EN");
    }

    #[test]
    fn reports_a_chapter_that_does_not_exist() {
        let world = alpha_world();

        let error = world.fail(
            &workspace_scope(),
            "read_novel_chapter",
            json!({ "novelId": world.novel_id, "chapter": 9 }),
        );

        assert_eq!(
            error,
            format!("chapter 9 not found in novel {}", world.novel_id)
        );
    }
}

mod mcp_knowledge {
    use super::*;

    fn read(world: &World, args: Value) -> Value {
        let mut full = json!({ "novelId": world.novel_id, "lang": "src" });
        for (key, value) in args.as_object().unwrap() {
            full[key] = value.clone();
        }
        world.read("read_novel_knowledge", full)
    }

    fn names(page: &Value) -> Vec<String> {
        let mut names: Vec<String> = page["entities"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entity| entity["name"].as_str().unwrap().to_string())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn returns_an_empty_page_before_any_analysis() {
        let world = alpha_world();

        let page = read(&world, json!({}));

        assert_eq!(page["entities"], json!([]));
        assert_eq!(page["total"], 0);
        assert_eq!(page["next"], Value::Null);
        assert_eq!(page["lang"], "src");
    }

    #[test]
    fn lists_the_entities_with_their_chapters() {
        let world = analyzed_world();

        let page = read(&world, json!({}));

        assert_eq!(page["total"], 3);
        assert_eq!(names(&page), ["Aria", "Boris", "Cora"]);
        let aria = page["entities"]
            .as_array()
            .unwrap()
            .iter()
            .find(|entity| entity["name"] == "Aria")
            .unwrap();
        assert_eq!(aria["type"], "persona");
        assert_eq!(aria["aliases"], json!(["Ghost"]));
        assert_eq!(aria["chapters"], json!([1]));
        assert!(
            page["types"]
                .as_array()
                .unwrap()
                .contains(&json!("persona"))
        );
        assert!(
            page["predicates"]
                .as_array()
                .unwrap()
                .contains(&json!("persona_of"))
        );
    }

    #[test]
    fn returns_the_facts_that_touch_the_page() {
        let world = analyzed_world();

        let page = read(&world, json!({}));
        let only_boris = read(&world, json!({ "query": "boris" }));

        assert_eq!(page["facts"].as_array().unwrap().len(), 1);
        assert_eq!(page["facts"][0]["pred"], "persona_of");
        assert_eq!(page["facts"][0]["chapters"], json!([1]));
        assert_eq!(only_boris["facts"], json!([]));
    }

    #[test]
    fn pages_the_entities_by_offset_and_limit() {
        let world = analyzed_world();

        let first = read(&world, json!({ "limit": 2 }));
        let rest = read(&world, json!({ "offset": 2, "limit": 2 }));

        assert_eq!(first["entities"].as_array().unwrap().len(), 2);
        assert_eq!(first["next"], 2);
        assert_eq!(rest["entities"].as_array().unwrap().len(), 1);
        assert_eq!(rest["next"], Value::Null);
        assert_eq!(rest["total"], 3);
    }

    #[test]
    fn raises_a_limit_of_zero_to_one_entity() {
        let world = analyzed_world();

        let page = read(&world, json!({ "limit": 0 }));

        assert_eq!(page["entities"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn filters_by_type() {
        let world = analyzed_world();

        let page = read(&world, json!({ "type": "character" }));

        assert_eq!(names(&page), ["Cora"]);
        assert_eq!(page["total"], 1);
    }

    #[test]
    fn matches_a_query_against_names_and_aliases() {
        let world = analyzed_world();

        let by_alias = read(&world, json!({ "query": " gHOST " }));
        let by_name = read(&world, json!({ "query": "boris" }));
        let blank = read(&world, json!({ "query": "   " }));

        assert_eq!(names(&by_alias), ["Aria"]);
        assert_eq!(names(&by_name), ["Boris"]);
        assert_eq!(blank["total"], 3);
    }

    #[test]
    fn rejects_an_unknown_language() {
        let world = alpha_world();

        let error = world.fail(
            &workspace_scope(),
            "read_novel_knowledge",
            json!({ "novelId": world.novel_id, "lang": "FR" }),
        );

        assert!(error.contains("FR"), "{error}");
    }
}

mod mcp_search {
    use super::*;

    fn search(world: &World, args: Value) -> Value {
        let mut full = json!({ "novelId": world.novel_id });
        for (key, value) in args.as_object().unwrap() {
            full[key] = value.clone();
        }
        world.read("search_novel", full)
    }

    fn titled_chapters() -> World {
        let (host, _folder) = workspace_host();
        let summary = import_chapters(
            &host,
            &[
                ("Prologue", "alpha 1"),
                ("Two", "alpha 2"),
                ("Three", "alpha 3"),
            ],
        );
        World {
            host,
            novel_id: novel_id_of(&summary),
        }
    }

    #[test]
    fn finds_the_paragraphs_of_the_source_text() {
        let world = alpha_world();

        let found = search(&world, json!({ "query": "alpha" }));

        assert_eq!(found["total"], 1);
        assert_eq!(found["hits"], 3);
        assert_eq!(found["limited"], false);
        assert_eq!(found["chapters"][0]["chapter"], 1);
        assert_eq!(
            found["chapters"][0]["hits"][0],
            json!({ "p": 1, "text": "alpha one" })
        );
    }

    #[test]
    fn trims_the_query_and_ignores_the_case() {
        let world = alpha_world();

        let found = search(&world, json!({ "query": "  BETA " }));

        assert_eq!(found["query"], "BETA");
        assert_eq!(found["total"], 1);
        assert_eq!(found["chapters"][0]["chapter"], 2);
    }

    #[test]
    fn flags_a_match_on_a_chapter_title() {
        let world = titled_chapters();

        let found = search(&world, json!({ "query": "prologue" }));

        assert_eq!(found["total"], 1);
        assert_eq!(found["chapters"][0]["chapter"], 1);
        assert_eq!(found["chapters"][0]["titleMatch"], true);
        assert_eq!(found["chapters"][0]["hits"], json!([]));
        assert_eq!(found["hits"], 1);
    }

    #[test]
    fn rejects_an_empty_query() {
        let world = alpha_world();

        let error = world.fail(
            &workspace_scope(),
            "search_novel",
            json!({ "novelId": world.novel_id, "query": "   " }),
        );

        assert_eq!(error, "argument 'query' must not be empty");
    }

    #[test]
    fn pages_the_matching_chapters() {
        let world = titled_chapters();

        let first = search(&world, json!({ "query": "alpha", "limit": 1 }));
        let middle = search(&world, json!({ "query": "alpha", "offset": 1, "limit": 1 }));
        let last = search(&world, json!({ "query": "alpha", "offset": 2, "limit": 5 }));

        assert_eq!(first["total"], 3);
        assert_eq!(first["next"], 1);
        assert_eq!(middle["chapters"][0]["chapter"], 2);
        assert_eq!(middle["next"], 2);
        assert_eq!(last["chapters"].as_array().unwrap().len(), 1);
        assert_eq!(last["next"], Value::Null);
    }

    #[test]
    fn searches_a_translation() {
        let (host, _folder) = workspace_host();
        let summary = import_translated_mockup(&host, &[(CHAPTER_TITLE, CHAPTER_CONTENT)]);
        let args = json!({ "novelId": novel_id_of(&summary), "query": "chapter 1", "lang": "EN" });

        let found = run_tool_json(&host, &workspace_scope(), "search_novel", args);

        assert_eq!(found["lang"], "EN");
        assert_eq!(found["total"], 1);
    }

    #[test]
    fn reports_nothing_for_an_absent_text() {
        let world = alpha_world();

        let found = search(&world, json!({ "query": "zzz" }));

        assert_eq!(found["total"], 0);
        assert_eq!(found["hits"], 0);
        assert_eq!(found["chapters"], json!([]));
        assert_eq!(found["next"], Value::Null);
    }
}

mod mcp_project {
    use super::*;

    #[test]
    fn lists_the_projects_with_their_modules() {
        let world = alpha_world();
        create_project_for(&world.host, "Adapted", world.novel_id);

        let listed = world.read("read_project", json!({}));

        let project = &listed[0];
        assert_eq!(project["name"], "Adapted");
        assert_eq!(project["novelId"], world.novel_id);
        assert_eq!(project["archived"], false);
        assert!(
            project["modules"]
                .as_array()
                .unwrap()
                .contains(&json!("scripting"))
        );
    }

    #[test]
    fn reads_a_project_with_its_novel_and_chapters() {
        let (host, _folder) = workspace_host();
        let (project_id, chapters) = project_with_chapters(&host, &["One", "Two"]);

        let project = run_tool_json(
            &host,
            &workspace_scope(),
            "read_project",
            json!({ "projectId": project_id }),
        );

        assert_eq!(project["projectId"], project_id);
        assert_eq!(project["novel"]["lang"], "ZH");
        assert_eq!(project["chapters"][1]["chapterId"], chapters[1]);
        assert_eq!(project["chapters"][1]["chapter"], 2);
        assert_eq!(project["chapters"][1]["title"], "Two");
        assert!(
            project["moduleStates"]
                .as_array()
                .unwrap()
                .iter()
                .any(|state| state["id"] == "scripting")
        );
    }

    #[test]
    fn reads_a_project_without_a_novel() {
        let world = alpha_world();
        let project_id = project_id_of(&create_project(&world.host, "Loose"));

        let project = world.read("read_project", json!({ "projectId": project_id }));

        assert_eq!(project["novel"], Value::Null);
        assert_eq!(project["chapters"], json!([]));
    }

    #[test]
    fn marks_a_novel_that_was_deleted() {
        let world = alpha_world();
        let project_id = project_id_of(&create_project_for(&world.host, "Orphan", world.novel_id));
        world
            .host
            .invoke("novel_delete", json!({ "ids": [world.novel_id] }))
            .unwrap();

        let project = world.read("read_project", json!({ "projectId": project_id }));

        assert_eq!(
            project["novel"],
            json!({ "novelId": world.novel_id, "missing": true })
        );
    }

    #[test]
    fn reports_a_project_that_does_not_exist() {
        let world = alpha_world();

        let error = world.fail(
            &workspace_scope(),
            "read_project",
            json!({ "projectId": 404 }),
        );

        assert_eq!(error, "project 404 not found");
    }

    #[test]
    fn reports_the_archived_state_of_a_project() {
        let world = alpha_world();
        let project_id = project_id_of(&create_project(&world.host, "Old"));
        world
            .host
            .invoke(
                "project_archive",
                json!({ "ids": [project_id], "archived": true }),
            )
            .unwrap();

        let project = world.read("read_project", json!({ "projectId": project_id }));

        assert_eq!(project["archived"], true);
        assert_eq!(project_named(&world.host, project_id)["archived"], true);
    }
}

mod mcp_scripting {
    use super::*;

    struct Scripted {
        chapter_id: String,
        folder: std::path::PathBuf,
        host: CommandHost,
        project_id: i64,
    }

    impl Scripted {
        fn diff(&self, blocks: Value) -> Result<ToolOutput, String> {
            run_tool(
                &self.host,
                &workspace_scope(),
                "diff_project_scripting",
                json!({
                    "projectId": self.project_id,
                    "unitId": self.chapter_id,
                    "summary": "Revise",
                    "blocks": blocks,
                }),
            )
        }

        fn read(&self, extra: Value) -> Value {
            let mut args = json!({ "projectId": self.project_id });
            for (key, value) in extra.as_object().unwrap() {
                args[key] = value.clone();
            }
            run_tool_json(
                &self.host,
                &workspace_scope(),
                "read_project_scripting",
                args,
            )
        }

        fn unit_file(&self) -> Option<Value> {
            read_unit_file(&self.folder, self.project_id, &self.chapter_id)
        }

        fn unit(&self) -> Value {
            self.read(json!({ "unitId": self.chapter_id }))
        }

        fn block_ids(&self) -> Vec<String> {
            self.unit()["blocks"]
                .as_array()
                .unwrap()
                .iter()
                .map(|block| block["id"].as_str().unwrap().to_string())
                .collect()
        }
    }

    fn scripted() -> Scripted {
        let (host, folder) = workspace_host();
        let (project_id, chapters) = project_with_chapters(&host, &["One", "Two"]);
        let blocks = json!([
            full_block("b1", "narration", "It was dark.", ""),
            full_block("b2", "dialogue", "Who is there?", "alice"),
            full_block("b3", "narration", "Nobody answered.", ""),
        ]);
        let script = audiobook_script(vec![chapter_unit(&chapters[0], blocks)]);
        create_script(&host, project_id, script);
        Scripted {
            chapter_id: chapters[0].clone(),
            folder,
            host,
            project_id,
        }
    }

    #[test]
    fn reports_a_project_that_has_no_script() {
        let world = alpha_world();
        let project_id = project_id_of(&create_project(&world.host, "Blank"));

        let error = world.fail(
            &workspace_scope(),
            "read_project_scripting",
            json!({ "projectId": project_id }),
        );

        assert!(error.contains("no script"), "{error}");
    }

    #[test]
    fn lists_the_units_of_the_script() {
        let world = scripted();

        let listing = world.read(json!({}));

        assert_eq!(listing["preset"], "audiobook");
        assert_eq!(listing["total"], 2);
        assert_eq!(listing["units"][0]["unitId"], world.chapter_id);
        assert_eq!(listing["units"][0]["blocks"], 3);
        assert_eq!(listing["units"][1]["blocks"], 0);
        assert_eq!(listing["next"], Value::Null);
    }

    #[test]
    fn pages_the_units() {
        let world = scripted();

        let first = world.read(json!({ "from": 1, "to": 1 }));
        let second = world.read(json!({ "from": 2 }));

        assert_eq!(first["units"].as_array().unwrap().len(), 1);
        assert_eq!(first["next"], 2);
        assert_eq!(second["units"][0]["title"], "Two");
        assert_eq!(second["next"], Value::Null);
    }

    #[test]
    fn reads_the_compact_blocks_of_a_unit() {
        let world = scripted();

        let unit = world.unit();

        assert_eq!(unit["total"], 3);
        assert_eq!(unit["words"], 8);
        let first = &unit["blocks"][0];
        assert_eq!(first["type"], "narration");
        assert_eq!(first["text"], "It was dark.");
        assert!(first.get("who").is_none());
        assert!(first.get("shot").is_none());
        assert_eq!(unit["blocks"][1]["who"], "alice");
    }

    #[test]
    fn puts_the_narrator_first_in_the_cast() {
        let world = scripted();

        let unit = world.unit();

        assert_eq!(
            unit["cast"][0],
            json!({ "id": "narr", "name": "Narrator", "kind": "narrator" })
        );
    }

    #[test]
    fn pages_the_blocks_of_a_unit() {
        let world = scripted();

        let page = world.read(json!({ "unitId": world.chapter_id, "from": 2, "to": 2 }));

        assert_eq!(page["blocks"].as_array().unwrap().len(), 1);
        assert_eq!(page["from"], 2);
        assert_eq!(page["next"], 3);
    }

    #[test]
    fn reports_a_unit_that_does_not_exist() {
        let world = scripted();

        let error = run_tool(
            &world.host,
            &workspace_scope(),
            "read_project_scripting",
            json!({ "projectId": world.project_id, "unitId": "nowhere" }),
        )
        .unwrap_err();

        assert_eq!(
            error,
            format!("unit nowhere not found in project {}", world.project_id)
        );
    }

    #[test]
    fn rejects_blocks_that_break_the_rules() {
        let world = scripted();
        let blocks = json!([
            { "type": "bogus", "text": "x" },
            { "type": "dialogue", "text": "no speaker" },
            { "type": "narration", "text": "ok", "who": "stranger" },
        ]);

        let output = world.diff(blocks).unwrap();

        let result: Value = serde_json::from_str(&output.text).unwrap();
        assert_eq!(result["ok"], false);
        let errors = error_messages(&result);
        assert!(errors[0].starts_with("type 'bogus' is not allowed"));
        assert!(errors.contains(&"a dialogue needs who".to_string()));
        assert!(errors.contains(&"who 'stranger' is not in the cast".to_string()));
        assert_eq!(result["errors"][1]["index"], 1);
        assert!(output.effects.is_empty());
    }

    #[test]
    fn rejects_a_block_id_that_is_not_in_the_unit() {
        let world = scripted();

        let output = world
            .diff(json!([{ "id": "ghost", "type": "narration", "text": "x" }]))
            .unwrap();

        let result: Value = serde_json::from_str(&output.text).unwrap();
        assert_eq!(result["ok"], false);
        assert_eq!(
            error_messages(&result),
            ["id 'ghost' is not in the unit; send null for a new block"]
        );
    }

    #[test]
    fn proposes_a_valid_rewrite_without_writing_it() {
        let world = scripted();
        let before = world.unit_file();
        let ids = world.block_ids();
        let blocks = json!([
            { "id": ids[0], "type": "narration", "text": "It was very dark." },
            { "id": ids[1], "type": "dialogue", "text": "Who is there?", "who": "alice" },
            { "type": "action", "text": "A door creaked." },
        ]);

        let output = world.diff(blocks).unwrap();

        let result: Value = serde_json::from_str(&output.text).unwrap();
        assert_eq!(result["ok"], true);
        assert_eq!(result["errors"], json!([]));
        assert_eq!(
            result["stats"],
            json!({ "added": 1, "removed": 1, "changed": 1 })
        );
        assert!(output.label.contains("+1 −1 ~1"));
        let proposals = proposals_of(&output);
        assert_eq!(proposals.len(), 1);
        let ActionProposal::Scripting(proposal) = proposals[0] else {
            panic!("expected a scripting proposal");
        };
        assert_eq!(proposal.project_id, world.project_id);
        assert_eq!(proposal.unit_id, world.chapter_id);
        assert_eq!(proposal.summary, "Revise");
        assert_eq!(proposal.incoming.len(), 3);
        assert_eq!(proposal.incoming[0].id, ids[0]);
        assert_eq!(proposal.incoming[2].id, "N1");
        assert_eq!(world.unit_file(), before);
    }

    #[test]
    fn fills_the_defaults_of_a_partial_block() {
        let world = scripted();

        let output = world
            .diff(json!([{ "type": "narration", "text": "Only text.", "who": null, "shot": null }]))
            .unwrap();

        let proposals = proposals_of(&output);
        let ActionProposal::Scripting(proposal) = proposals[0] else {
            panic!("expected a scripting proposal");
        };
        let block = &proposal.incoming[0];
        assert_eq!(block.text, "Only text.");
        assert_eq!(block.who, "narr");
        assert_eq!(block.shot, "WIDE");
        assert_eq!(block.time, "MORNING");
    }

    #[test]
    fn requires_a_summary_and_an_array_of_blocks() {
        let world = scripted();
        let scope = workspace_scope();
        let base = json!({ "projectId": world.project_id, "unitId": world.chapter_id });

        let mut no_summary = base.clone();
        no_summary["blocks"] = json!([]);
        let mut no_blocks = base.clone();
        no_blocks["summary"] = json!("x");
        let mut bad_block = no_blocks.clone();
        bad_block["blocks"] = json!(["text"]);

        assert_eq!(
            world.host_fail(&scope, no_summary),
            "missing string argument 'summary'"
        );
        assert_eq!(
            world.host_fail(&scope, no_blocks),
            "missing array argument 'blocks'"
        );
        assert_eq!(
            world.host_fail(&scope, bad_block),
            "blocks[0]: a block must be an object"
        );
    }

    impl Scripted {
        fn host_fail(&self, scope: &McpScope, args: Value) -> String {
            run_tool(&self.host, scope, "diff_project_scripting", args).unwrap_err()
        }
    }
}

mod mcp_lookbook {
    use super::*;

    struct Booked {
        folder: std::path::PathBuf,
        host: CommandHost,
        project_id: i64,
    }

    impl Booked {
        fn diff(&self, args: Value) -> Result<ToolOutput, String> {
            let mut full = json!({ "projectId": self.project_id, "summary": "Propose" });
            for (key, value) in args.as_object().unwrap() {
                full[key] = value.clone();
            }
            run_tool(
                &self.host,
                &workspace_scope(),
                "diff_project_lookbook",
                full,
            )
        }

        fn read(&self, args: Value) -> Result<Value, String> {
            let mut full = json!({ "projectId": self.project_id });
            for (key, value) in args.as_object().unwrap() {
                full[key] = value.clone();
            }
            run_tool(
                &self.host,
                &workspace_scope(),
                "read_project_lookbook",
                full,
            )
            .map(|output| serde_json::from_str(&output.text).unwrap())
        }
    }

    fn booked() -> Booked {
        let (host, folder) = workspace_host();
        let project_id = lookbook_project(&host);
        let mut hero = entry_json("hero", "character", vec![variant_json("v-base", true, 0)]);
        hero["name"] = json!("Hero");
        hero["description"] = json!("A tall knight");
        let mut city = entry_json("city", "location", vec![variant_json("v-day", true, 0)]);
        city["name"] = json!("City");
        city["description"] = json!("A busy harbour");
        let book = book_json(vec![hero, city]);
        save_book(&host, project_id, book).unwrap();
        Booked {
            folder,
            host,
            project_id,
        }
    }

    fn outcome(output: &ToolOutput) -> Value {
        serde_json::from_str(&output.text).unwrap()
    }

    #[test]
    fn reads_an_empty_lookbook_as_no_entries() {
        let (host, _folder) = workspace_host();
        let project_id = lookbook_project(&host);

        let listing = run_tool_json(
            &host,
            &workspace_scope(),
            "read_project_lookbook",
            json!({ "projectId": project_id }),
        );

        assert_eq!(listing["total"], 0);
        assert_eq!(listing["entries"], json!([]));
        assert_eq!(listing["next"], Value::Null);
    }

    #[test]
    fn lists_the_entries_and_filters_them_by_kind() {
        let world = booked();

        let all = world.read(json!({})).unwrap();
        let places = world.read(json!({ "kind": "location" })).unwrap();

        assert_eq!(all["total"], 2);
        assert_eq!(all["entries"][0]["entryId"], "hero");
        assert_eq!(all["entries"][0]["described"], true);
        assert_eq!(places["total"], 1);
        assert_eq!(places["entries"][0]["entryId"], "city");
    }

    #[test]
    fn pages_the_entries() {
        let world = booked();

        let first = world.read(json!({ "from": 1, "to": 1 })).unwrap();

        assert_eq!(first["entries"].as_array().unwrap().len(), 1);
        assert_eq!(first["next"], 2);
    }

    #[test]
    fn reads_an_entry_with_its_variants() {
        let world = booked();

        let entry = world.read(json!({ "entryId": "hero" })).unwrap();

        assert_eq!(entry["name"], "Hero");
        assert_eq!(entry["kind"], "character");
        assert_eq!(entry["description"], "A tall knight");
        assert_eq!(entry["variants"][0]["variantId"], "v-base");
        assert_eq!(entry["variants"][0]["base"], true);
    }

    #[test]
    fn rejects_an_unknown_kind_and_an_unknown_entry() {
        let world = booked();

        assert_eq!(
            world.read(json!({ "kind": "vehicle" })).unwrap_err(),
            "unknown lookbook kind 'vehicle'"
        );
        assert_eq!(
            world.read(json!({ "entryId": "ghost" })).unwrap_err(),
            "lookbook entry ghost not found"
        );
    }

    #[test]
    fn proposes_a_new_description_without_saving_it() {
        let world = booked();
        let before = read_book_file(&world.folder, world.project_id);

        let output = world
            .diff(json!({ "entryId": "hero", "description": "A tall, scarred knight" }))
            .unwrap();

        let result = outcome(&output);
        assert_eq!(result["ok"], true);
        assert_eq!(result["stats"]["changed"], 1);
        let proposals = proposals_of(&output);
        assert_eq!(proposals.len(), 1);
        let ActionProposal::Lookbook(proposal) = proposals[0] else {
            panic!("expected a lookbook proposal");
        };
        assert_eq!(proposal.entry_id, "hero");
        assert_eq!(proposal.entry_name, "Hero");
        assert_eq!(proposal.summary, "Propose");
        assert_eq!(read_book_file(&world.folder, world.project_id), before);
    }

    #[test]
    fn proposes_a_new_entry_from_a_kind_and_a_name() {
        let world = booked();

        let output = world
            .diff(json!({
                "kind": "artifact",
                "name": "  Sword  ",
                "description": "A rune blade",
            }))
            .unwrap();

        assert_eq!(outcome(&output)["ok"], true);
        let proposals = proposals_of(&output);
        let ActionProposal::Lookbook(proposal) = proposals[0] else {
            panic!("expected a lookbook proposal");
        };
        assert_eq!(proposal.entry_name, "Sword");
        assert_eq!(proposal.incoming.entry.as_ref().unwrap().name, "Sword");
        assert!(!["hero", "city"].contains(&proposal.entry_id.as_str()));
        let again = world
            .diff(json!({ "kind": "artifact", "name": "Sword", "description": "A rune blade" }))
            .unwrap();
        let ActionProposal::Lookbook(repeat) = proposals_of(&again)[0] else {
            panic!("expected a lookbook proposal");
        };
        assert_eq!(repeat.entry_id, proposal.entry_id);
    }

    #[test]
    fn proposes_a_variant_for_an_entry() {
        let world = booked();

        let output = world
            .diff(json!({
                "entryId": "hero",
                "newVariants": [{ "name": "Armor", "description": "Plate armor" }],
            }))
            .unwrap();

        let result = outcome(&output);
        assert_eq!(result["ok"], true);
        assert_eq!(result["stats"]["added"], 1);
    }

    #[test]
    fn rejects_new_entry_keys_next_to_an_entry_id() {
        let world = booked();

        let error = world
            .diff(json!({ "entryId": "hero", "kind": "character", "name": "Hero" }))
            .unwrap_err();

        assert_eq!(
            error,
            "send `entryId` to change an entry, or `kind` and `name` without `entryId` to create one"
        );
    }

    #[test]
    fn requires_a_kind_and_a_name_for_a_new_entry() {
        let world = booked();

        assert_eq!(
            world.diff(json!({ "name": "Sword" })).unwrap_err(),
            "a new entry needs `kind`; send `entryId` to change an entry"
        );
        assert_eq!(
            world.diff(json!({ "kind": "artifact" })).unwrap_err(),
            "missing string argument 'name'"
        );
        assert_eq!(
            world
                .diff(json!({ "kind": "vehicle", "name": "Car" }))
                .unwrap_err(),
            "unknown lookbook kind 'vehicle'"
        );
    }

    #[test]
    fn reports_an_entry_id_that_does_not_exist() {
        let world = booked();

        let error = world
            .diff(json!({ "entryId": "ghost", "description": "x" }))
            .unwrap_err();

        assert_eq!(error, "lookbook entry ghost not found");
    }

    #[test]
    fn rejects_a_proposal_that_changes_nothing() {
        let world = booked();

        let output = world
            .diff(json!({ "entryId": "hero", "description": "A tall knight" }))
            .unwrap();

        let result = outcome(&output);
        assert_eq!(result["ok"], false);
        assert_eq!(
            error_messages(&result),
            ["the proposal changes no description"]
        );
        assert!(output.effects.is_empty());
    }

    #[test]
    fn rejects_an_empty_description() {
        let world = booked();

        let output = world
            .diff(json!({ "entryId": "hero", "description": "   " }))
            .unwrap();

        let result = outcome(&output);
        assert_eq!(result["ok"], false);
        assert_eq!(result["errors"][0]["field"], "description");
        assert!(output.effects.is_empty());
    }

    #[test]
    fn rejects_text_for_a_variant_that_does_not_exist() {
        let world = booked();

        let output = world
            .diff(json!({
                "entryId": "hero",
                "variants": [{ "variantId": "v-none", "description": "x" }],
            }))
            .unwrap();

        let result = outcome(&output);
        assert_eq!(result["ok"], false);
        assert_eq!(result["errors"][0]["variantId"], "v-none");
        assert!(output.effects.is_empty());
    }

    #[test]
    fn rejects_malformed_variant_arguments() {
        let world = booked();

        let texts = world
            .diff(json!({ "entryId": "hero", "variants": "none" }))
            .unwrap_err();
        let added = world
            .diff(json!({ "entryId": "hero", "newVariants": [{ "name": "A" }] }))
            .unwrap_err();

        assert!(texts.starts_with("argument 'variants': "), "{texts}");
        assert!(added.starts_with("argument 'newVariants': "), "{added}");
    }

    #[test]
    fn rejects_a_knowledge_id_without_a_linked_novel() {
        let world = booked();

        let output = world
            .diff(json!({
                "kind": "character",
                "name": "Aria",
                "kbId": "kb-1",
                "description": "A scout",
            }))
            .unwrap();

        let result = outcome(&output);
        assert_eq!(result["ok"], false);
        assert_eq!(result["errors"][0]["field"], "kbId");
        assert_eq!(error_messages(&result), ["the project has no linked novel"]);
    }

    #[test]
    fn checks_the_knowledge_id_against_the_novel() {
        let world = analyzed_world();
        let project_id = project_id_of(&create_project_for(&world.host, "Linked", world.novel_id));
        let known = entity_id("character", "Cora");
        let propose = |kb_id: &str| {
            let output = run_tool(
                &world.host,
                &workspace_scope(),
                "diff_project_lookbook",
                json!({
                    "projectId": project_id,
                    "summary": "Add",
                    "kind": "character",
                    "name": "Cora",
                    "kbId": kb_id,
                    "description": "A scout",
                }),
            )
            .unwrap();
            outcome(&output)
        };

        let missing = propose("kb-404");
        let found = propose(&known);

        assert_eq!(missing["ok"], false);
        assert_eq!(
            error_messages(&missing),
            ["no entity kb-404 in the src knowledge base"]
        );
        assert_eq!(found["ok"], true);
    }
}
