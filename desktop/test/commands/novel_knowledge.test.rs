use crate::features::novel::knowledge::merge::entity_id;
use crate::features::novel::knowledge::merge::fact_id;
use crate::testing::analyzer::Draft;
use crate::testing::analyzer::Entity;
use crate::testing::analyzer::Link;
use crate::testing::analyzer::Script;
use crate::testing::analyzer::ScriptedAnalyzer;
use crate::testing::analyzer::analysis_request;
use crate::testing::analyzer::persona_draft;
use crate::testing::host::CommandHost;
use crate::testing::novels::chapter_id_at;
use crate::testing::novels::chapters_of;
use crate::testing::novels::code_of;
use crate::testing::novels::import_chapters;
use crate::testing::novels::import_translated_mockup;
use crate::testing::novels::novel_id_of;
use crate::testing::novels::paragraphs_of;
use crate::testing::novels::workspace_host;
use serde_json::Value;
use serde_json::json;
use std::fs;
use std::path::PathBuf;

const MISSING_ID: i64 = 999;
const WORLD_CHAPTERS: [(&str, &str); 2] = [
    ("A", "星陨剑出鞘\n月影剑归鞘\n星陨城下传天罡诀"),
    ("B", "月影剑再现\n星陨城外"),
];

struct Fixture {
    chapter_ids: Vec<String>,
    folder: PathBuf,
    host: CommandHost,
    novel_id: i64,
}

impl Fixture {
    fn accept(&self, chapters: &[i64]) -> Result<Value, Value> {
        self.host.invoke(
            "novel_knowledge_stale_accept",
            json!({ "novelId": self.novel_id, "lang": "src", "chapters": chapters }),
        )
    }

    fn analyze(&self, lang: &str) {
        let ids: Vec<&str> = self.chapter_ids.iter().map(String::as_str).collect();
        let run = self
            .host
            .run_pipeline(analysis_request(self.novel_id, lang, &[&ids]));
        let finished = &run.events.last().unwrap()["pipeline"];
        assert_eq!(finished["status"], "completed");
    }

    fn clear(&self) -> Result<Value, Value> {
        self.host
            .invoke("novel_knowledge_clear", json!({ "novelId": self.novel_id }))
    }

    fn edit(&self, edits: Value) -> Result<Value, Value> {
        self.edit_in("src", edits)
    }

    fn edit_in(&self, lang: &str, edits: Value) -> Result<Value, Value> {
        self.host.invoke(
            "novel_knowledge_edit",
            json!({ "novelId": self.novel_id, "lang": lang, "edits": edits }),
        )
    }

    fn edit_original(&self, index: usize, text: &str) {
        self.host
            .invoke(
                "novel_paragraph_update",
                json!({
                    "novelId": self.novel_id,
                    "chapterId": self.chapter_ids[index],
                    "n": 1,
                    "text": text,
                }),
            )
            .unwrap();
    }

    fn edited(&self, edits: Value) -> Value {
        self.edit(edits).unwrap()
    }

    fn file_bytes(&self, lang_dir: &str, index: usize) -> Vec<u8> {
        fs::read(
            self.knowledge_dir(lang_dir)
                .join(format!("chapter_{}.json", self.chapter_ids[index])),
        )
        .unwrap()
    }

    fn knowledge(&self) -> Value {
        self.knowledge_in("src")
    }

    fn knowledge_dir(&self, lang_dir: &str) -> PathBuf {
        self.folder
            .join("novels")
            .join(self.novel_id.to_string())
            .join(format!("knowledgebase_{lang_dir}"))
    }

    fn knowledge_in(&self, lang: &str) -> Value {
        self.host
            .invoke(
                "novel_knowledge_get",
                json!({ "novelId": self.novel_id, "lang": lang }),
            )
            .unwrap()
    }
}

fn analyzed_world() -> Fixture {
    let fixture = fixture_of(&WORLD_CHAPTERS, world_script());
    fixture.analyze("src");
    fixture
}

fn entity_ids(kind: &str, names: &[&str]) -> Vec<String> {
    names.iter().map(|name| entity_id(kind, name)).collect()
}

fn evidence_of(item: &Value) -> Vec<(i64, i64)> {
    item["ev"]
        .as_array()
        .unwrap()
        .iter()
        .map(|evidence| {
            (
                evidence["chapter"].as_i64().unwrap(),
                evidence["p"].as_i64().unwrap(),
            )
        })
        .collect()
}

fn fixture_of(chapters: &[(&str, &str)], script: Script) -> Fixture {
    let (host, folder) = workspace_host();
    host.manage_analysis(ScriptedAnalyzer::new(script));
    let novel_id = novel_id_of(&import_chapters(&host, chapters));
    let chapters = chapters_of(&host, novel_id);
    let chapter_ids = (0..chapters.as_array().unwrap().len())
        .map(|index| chapter_id_at(&chapters, index))
        .collect();
    Fixture {
        chapter_ids,
        folder,
        host,
        novel_id,
    }
}

fn has_item(knowledge: &Value, id: &str) -> bool {
    knowledge["items"]
        .as_array()
        .unwrap()
        .iter()
        .any(|item| item["id"] == id)
}

fn ids_of(knowledge: &Value, kind: &str) -> Vec<String> {
    let mut ids: Vec<String> = knowledge["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["kind"] == kind)
        .map(|item| item["id"].as_str().unwrap().to_string())
        .collect();
    ids.sort();
    ids
}

fn item_of<'a>(knowledge: &'a Value, id: &str) -> &'a Value {
    knowledge["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["id"] == id)
        .unwrap_or_else(|| panic!("the knowledge has no item {id}"))
}

fn names_of(value: &Value) -> Vec<&str> {
    value
        .as_array()
        .unwrap()
        .iter()
        .map(|name| name.as_str().unwrap())
        .collect()
}

fn persona_fixture() -> Fixture {
    let fixture = fixture_of(&[("A", "这是第一章的内容")], Script::Fixed(persona_draft()));
    fixture.analyze("src");
    fixture
}

fn quote(chapter: i64, p: i64, q: &str) -> Value {
    json!({ "chapter": chapter, "p": p, "q": q })
}

fn quote_list(chapter: i64, p: i64, q: &str) -> Value {
    json!([quote(chapter, p, q)])
}

fn sorted(mut ids: Vec<String>) -> Vec<String> {
    ids.sort();
    ids
}

fn translated_fixture() -> Fixture {
    let (host, folder) = workspace_host();
    host.manage_analysis(ScriptedAnalyzer::new(Script::Fixed(persona_draft())));
    let summary = import_translated_mockup(&host, &[("A", "这是第一章的内容")]);
    let novel_id = novel_id_of(&summary);
    let chapter_ids = vec![chapter_id_at(&chapters_of(&host, novel_id), 0)];
    Fixture {
        chapter_ids,
        folder,
        host,
        novel_id,
    }
}

fn world_a() -> Draft {
    Draft::entities(vec![
        Entity::new("persona", "艾琳")
            .titles(&["勇者"])
            .aliases(&["小艾"]),
        Entity::new("persona", "琳儿").at(2).aliases(&["小琳"]),
        Entity::new("persona", "云舒").at(3),
        Entity::new("character", "Aileen"),
        Entity::new("term", "星陨剑"),
        Entity::new("term", "月影剑").at(2),
        Entity::new("location", "星陨城").at(3),
    ])
    .with_links(vec![
        Link::new("persona_of", "艾琳", Some("Aileen")),
        Link::new("persona_of", "琳儿", Some("Aileen")).at(2),
    ])
    .with_facts(vec![
        Link::new("occupation", "艾琳", None),
        Link::new("kin_of", "琳儿", Some("艾琳")).at(2),
        Link::new("resides_at", "艾琳", Some("星陨城")).at(3),
    ])
}

fn world_b() -> Draft {
    Draft::entities(vec![
        Entity::new("persona", "琳儿").titles(&["剑姬"]),
        Entity::new("character", "Aileen"),
        Entity::new("term", "月影剑"),
        Entity::new("location", "星陨城").at(2),
    ])
    .with_links(vec![Link::new("persona_of", "琳儿", Some("Aileen"))])
    .with_facts(vec![Link::new("resides_at", "琳儿", Some("星陨城")).at(2)])
}

fn world_script() -> Script {
    Script::ByTitle(vec![("A", world_a()), ("B", world_b())])
}

mod novel_knowledge_clear {
    use super::*;

    #[test]
    fn removes_the_knowledge_of_every_language() {
        let fixture = translated_fixture();
        for lang in ["src", "VI", "EN"] {
            fixture.analyze(lang);
        }
        for dir in ["src", "vi", "en"] {
            assert!(fixture.knowledge_dir(dir).is_dir());
        }

        let cleared = fixture.clear();

        assert_eq!(cleared, Ok(Value::Null));
        for dir in ["src", "vi", "en"] {
            assert!(!fixture.knowledge_dir(dir).exists());
        }
        for lang in ["src", "VI", "EN"] {
            assert_eq!(fixture.knowledge_in(lang)["items"], json!([]));
            assert_eq!(fixture.knowledge_in(lang)["analyzed"], json!({}));
        }
    }

    #[test]
    fn can_run_again_when_nothing_is_left() {
        let fixture = persona_fixture();
        fixture.clear().unwrap();

        let cleared = fixture.clear();

        assert_eq!(cleared, Ok(Value::Null));
    }

    #[test]
    fn keeps_the_text_of_the_chapters() {
        let fixture = persona_fixture();

        fixture.clear().unwrap();

        let paragraphs = paragraphs_of(&fixture.host, fixture.novel_id, &fixture.chapter_ids[0]);
        assert_eq!(paragraphs[0]["text"], "这是第一章的内容");
    }

    #[test]
    fn rejects_an_unknown_novel() {
        let fixture = persona_fixture();

        let result = fixture
            .host
            .invoke("novel_knowledge_clear", json!({ "novelId": MISSING_ID }));

        assert_eq!(code_of(result), "not_found");
        assert!(fixture.knowledge_dir("src").is_dir());
    }

    #[test]
    fn goes_away_with_the_deleted_novel() {
        let fixture = persona_fixture();

        fixture
            .host
            .invoke("novel_delete", json!({ "ids": [fixture.novel_id] }))
            .unwrap();

        assert!(!fixture.knowledge_dir("src").exists());
        let result = fixture.host.invoke(
            "novel_knowledge_get",
            json!({ "novelId": fixture.novel_id, "lang": "src" }),
        );
        assert_eq!(code_of(result), "not_found");
    }
}

mod novel_knowledge_edit {
    use super::*;

    mod add_entity {
        use super::*;

        fn add(fixture: &Fixture, entity: Value) -> Result<Value, Value> {
            fixture.edit(json!([entity]))
        }

        fn term(name: &str, ev: Value) -> Value {
            json!({ "k": "add_entity", "ref": "new", "type": "term", "name": name, "ev": ev })
        }

        #[test]
        fn adds_an_entity_backed_by_the_text() {
            let fixture = analyzed_world();
            let id = entity_id("term", "天罡诀");

            let result = add(&fixture, term("天罡诀", quote_list(1, 3, "天罡诀"))).unwrap();

            assert_eq!(result["remap"], json!({ "new": id }));
            let entity = item_of(&result["knowledge"], &id);
            assert_eq!(entity["name"], "天罡诀");
            assert_eq!(entity["ev"][0]["verified"], true);
            assert_eq!(evidence_of(entity), [(1, 3)]);
            assert_eq!(result["knowledge"]["analyzed"]["1"]["entities"], 8);
            assert_eq!(fixture.knowledge(), result["knowledge"]);
        }

        #[test]
        fn adds_a_persona_whose_name_is_not_in_the_text() {
            let fixture = analyzed_world();
            let entity = json!({
                "k": "add_entity",
                "ref": "new",
                "type": "persona",
                "name": "Newbie",
                "titles": [" Sage "],
                "aliases": ["Nub", "nub"],
                "ev": quote_list(1, 2, "月影剑归鞘"),
            });

            let result = add(&fixture, entity).unwrap();

            let persona = item_of(&result["knowledge"], &entity_id("persona", "Newbie"));
            assert_eq!(persona["titles"], json!(["Sage"]));
            assert_eq!(persona["aliases"], json!(["Nub"]));
        }

        #[test]
        fn extends_an_entity_that_already_exists() {
            let fixture = analyzed_world();
            let id = entity_id("term", "星陨剑");

            let result = add(&fixture, term("星陨剑", quote_list(1, 3, "天罡诀"))).unwrap();

            assert_eq!(
                evidence_of(item_of(&result["knowledge"], &id)),
                [(1, 1), (1, 3)]
            );
            assert_eq!(ids_of(&result["knowledge"], "entity").len(), 7);
        }

        #[test]
        fn rejects_a_name_absent_from_the_text() {
            let fixture = analyzed_world();
            let before = fixture.knowledge();

            let result = add(&fixture, term("Ghost", quote_list(1, 3, "天罡诀")));

            assert_eq!(code_of(result), "text_not_found");
            assert_eq!(fixture.knowledge(), before);
        }

        #[test]
        fn rejects_titles_on_a_term() {
            let fixture = analyzed_world();
            let mut entity = term("天罡诀", quote_list(1, 3, "天罡诀"));
            entity["titles"] = json!(["Sage"]);

            let result = add(&fixture, entity);

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_entity_without_evidence() {
            let fixture = analyzed_world();

            let result = add(&fixture, term("天罡诀", json!([])));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_type() {
            let fixture = analyzed_world();
            let mut entity = term("天罡诀", quote_list(1, 3, "天罡诀"));
            entity["type"] = json!("wizard");

            let result = add(&fixture, entity);

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_empty_name() {
            let fixture = analyzed_world();

            let result = add(&fixture, term("  ", quote_list(1, 3, "天罡诀")));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_a_quote_absent_from_the_chapter() {
            let fixture = analyzed_world();

            let result = add(&fixture, term("天罡诀", quote_list(1, 1, "天罡诀")));

            assert_eq!(code_of(result), "evidence_invalid");
        }

        #[test]
        fn rejects_a_chapter_without_analysis() {
            let fixture = analyzed_world();

            let result = add(&fixture, term("天罡诀", quote_list(9, 1, "天罡诀")));

            assert_eq!(code_of(result), "not_found");
        }
    }

    mod add_fact {
        use super::*;

        fn add(fixture: &Fixture, fact: Value) -> Result<Value, Value> {
            fixture.edit(json!([fact]))
        }

        fn fact(pred: &str, subject: &str, object: Option<&str>, ev: Value) -> Value {
            json!({
                "k": "add_fact",
                "ref": "new",
                "pred": pred,
                "subject": subject,
                "object": object,
                "ev": ev,
            })
        }

        #[test]
        fn adds_a_scalar_fact() {
            let fixture = analyzed_world();
            let location = entity_id("location", "星陨城");
            let id = fact_id("appearance", &location, None);

            let result = add(
                &fixture,
                fact("appearance", &location, None, quote_list(1, 3, "星陨城下")),
            )
            .unwrap();

            assert_eq!(result["remap"], json!({ "new": id }));
            assert_eq!(evidence_of(item_of(&result["knowledge"], &id)), [(1, 3)]);
        }

        #[test]
        fn adds_a_relationship() {
            let fixture = analyzed_world();
            let (ellen, cloud) = (entity_id("persona", "艾琳"), entity_id("persona", "云舒"));
            let id = fact_id("ally_of", &ellen, Some(&cloud));

            let result = add(
                &fixture,
                fact(
                    "ally_of",
                    &ellen,
                    Some(&cloud),
                    quote_list(1, 2, "月影剑归鞘"),
                ),
            )
            .unwrap();

            let added = item_of(&result["knowledge"], &id);
            assert_eq!(added["subject"], ellen);
            assert_eq!(added["object"], cloud);
            assert_eq!(result["knowledge"]["analyzed"]["1"]["facts"], 6);
        }

        #[test]
        fn copies_the_entities_into_the_chapter() {
            let fixture = analyzed_world();
            let (ellen, lynn) = (entity_id("persona", "艾琳"), entity_id("persona", "琳儿"));
            let id = fact_id("ally_of", &ellen, Some(&lynn));

            let result = add(
                &fixture,
                fact(
                    "ally_of",
                    &ellen,
                    Some(&lynn),
                    quote_list(2, 1, "月影剑再现"),
                ),
            )
            .unwrap();

            assert_eq!(evidence_of(item_of(&result["knowledge"], &id)), [(2, 1)]);
            let chapter = &result["knowledge"]["analyzed"]["2"];
            assert_eq!(chapter["entities"], 5);
            assert_eq!(chapter["facts"], 3);
        }

        #[test]
        fn rejects_an_unknown_predicate() {
            let fixture = analyzed_world();
            let location = entity_id("location", "星陨城");

            let result = add(
                &fixture,
                fact("loves", &location, None, quote_list(1, 3, "星陨城下")),
            );

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_object_on_a_scalar_fact() {
            let fixture = analyzed_world();
            let (ellen, lynn) = (entity_id("persona", "艾琳"), entity_id("persona", "琳儿"));

            let result = add(
                &fixture,
                fact(
                    "occupation",
                    &ellen,
                    Some(&lynn),
                    quote_list(1, 1, "星陨剑出鞘"),
                ),
            );

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_a_relationship_without_an_object() {
            let fixture = analyzed_world();
            let ellen = entity_id("persona", "艾琳");

            let result = add(
                &fixture,
                fact("kin_of", &ellen, None, quote_list(1, 1, "星陨剑出鞘")),
            );

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_a_fact_without_evidence() {
            let fixture = analyzed_world();
            let ellen = entity_id("persona", "艾琳");

            let result = add(&fixture, fact("occupation", &ellen, None, json!([])));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_entity() {
            let fixture = analyzed_world();

            let result = add(
                &fixture,
                fact(
                    "occupation",
                    "Eunknown",
                    None,
                    quote_list(1, 1, "星陨剑出鞘"),
                ),
            );

            assert_eq!(code_of(result), "not_found");
        }

        #[test]
        fn rejects_a_link_from_an_entity_to_itself() {
            let fixture = analyzed_world();
            let ellen = entity_id("persona", "艾琳");

            let result = add(
                &fixture,
                fact(
                    "kin_of",
                    &ellen,
                    Some(&ellen),
                    quote_list(1, 1, "星陨剑出鞘"),
                ),
            );

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_a_quote_absent_from_the_chapter() {
            let fixture = analyzed_world();
            let ellen = entity_id("persona", "艾琳");

            let result = add(
                &fixture,
                fact("occupation", &ellen, None, quote_list(1, 1, "月影剑归鞘")),
            );

            assert_eq!(code_of(result), "evidence_invalid");
        }

        #[test]
        fn rejects_a_chapter_without_analysis() {
            let fixture = analyzed_world();
            let ellen = entity_id("persona", "艾琳");

            let result = add(
                &fixture,
                fact("occupation", &ellen, None, quote_list(9, 1, "星陨剑出鞘")),
            );

            assert_eq!(code_of(result), "not_found");
        }
    }

    mod atomicity {
        use super::*;

        #[test]
        fn keeps_everything_when_a_later_edit_fails() {
            let fixture = analyzed_world();
            let before = fixture.knowledge();
            let files = [fixture.file_bytes("src", 0), fixture.file_bytes("src", 1)];

            let result = fixture.edit(json!([
                { "k": "rename", "id": entity_id("persona", "艾琳"), "name": "Ellen" },
                { "k": "del", "id": entity_id("term", "星陨剑") },
                { "k": "del", "id": "Eunknown" },
            ]));

            assert_eq!(code_of(result), "not_found");
            assert_eq!(fixture.knowledge(), before);
            assert_eq!(
                files,
                [fixture.file_bytes("src", 0), fixture.file_bytes("src", 1)]
            );
        }

        #[test]
        fn applies_the_edits_in_order() {
            let fixture = analyzed_world();
            let old = entity_id("persona", "琳儿");

            let result = fixture
                .edit(json!([
                    { "k": "rename", "id": old, "name": "琳琳" },
                    { "k": "props", "id": old, "aliases": ["月影剑"] },
                    { "k": "merge", "sources": [old], "target": entity_id("persona", "艾琳") },
                ]))
                .unwrap();

            let ellen = item_of(&result["knowledge"], &entity_id("persona", "艾琳"));
            assert_eq!(names_of(&ellen["aliases"]), ["小艾", "月影剑"]);
            assert!(!has_item(
                &result["knowledge"],
                &entity_id("persona", "琳琳")
            ));
            assert_eq!(result["remap"][&old], entity_id("persona", "艾琳"));
        }

        #[test]
        fn rejects_an_empty_edit_list() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unsupported_language() {
            let fixture = analyzed_world();

            let result = fixture.edit_in("vi", json!([{ "k": "del", "id": "E1" }]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_novel() {
            let fixture = analyzed_world();

            let result = fixture.host.invoke(
                "novel_knowledge_edit",
                json!({
                    "novelId": MISSING_ID,
                    "lang": "src",
                    "edits": [{ "k": "del", "id": "E1" }],
                }),
            );

            assert_eq!(code_of(result), "not_found");
        }

        #[test]
        fn edits_one_language_and_leaves_the_others() {
            let fixture = translated_fixture();
            fixture.analyze("src");
            fixture.analyze("VI");
            let persona = entity_id("persona", "艾琳");
            let renamed = entity_id("persona", "Ellen");

            let result = fixture
                .edit_in(
                    "VI",
                    json!([{ "k": "rename", "id": persona, "name": "Ellen" }]),
                )
                .unwrap();

            assert_eq!(result["knowledge"]["lang"], "VI");
            assert!(has_item(&result["knowledge"], &renamed));
            assert!(has_item(&fixture.knowledge(), &persona));
            assert!(!has_item(&fixture.knowledge(), &renamed));
        }
    }

    mod character {
        use super::*;

        #[test]
        fn creates_the_character_of_a_bare_persona() {
            let fixture = analyzed_world();
            let persona = entity_id("persona", "云舒");
            let character = entity_id("character", "云舒");

            let result = fixture.edited(json!([{ "k": "character", "persona": persona }]));

            let knowledge = &result["knowledge"];
            assert_eq!(item_of(knowledge, &character)["type"], "character");
            let link = item_of(
                knowledge,
                &fact_id("persona_of", &persona, Some(&character)),
            );
            assert_eq!(evidence_of(link), [(1, 3)]);
        }

        #[test]
        fn rejects_a_persona_that_already_has_one() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "character", "persona": entity_id("persona", "艾琳") }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_entity_that_is_not_a_persona() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "character", "persona": entity_id("term", "星陨剑") }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_entity() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([{ "k": "character", "persona": "Eunknown" }]));

            assert_eq!(code_of(result), "not_found");
        }
    }

    mod del {
        use super::*;

        #[test]
        fn removes_an_entity_with_the_facts_about_it() {
            let fixture = analyzed_world();
            let location = entity_id("location", "星陨城");

            let result = fixture.edited(json!([{ "k": "del", "id": location }]));

            let knowledge = &result["knowledge"];
            assert!(!has_item(knowledge, &location));
            assert_eq!(ids_of(knowledge, "fact").len(), 4);
            assert_eq!(knowledge["analyzed"]["1"]["entities"], 6);
            assert_eq!(knowledge["analyzed"]["1"]["facts"], 4);
            assert_eq!(knowledge["analyzed"]["2"]["entities"], 3);
            assert_eq!(knowledge["analyzed"]["2"]["facts"], 1);
            assert_eq!(fixture.knowledge(), *knowledge);
        }

        #[test]
        fn removes_only_the_fact() {
            let fixture = analyzed_world();
            let (ellen, location) = (
                entity_id("persona", "艾琳"),
                entity_id("location", "星陨城"),
            );
            let fact = fact_id("resides_at", &ellen, Some(&location));

            let result = fixture.edited(json!([{ "k": "del", "id": fact }]));

            let knowledge = &result["knowledge"];
            assert!(!has_item(knowledge, &fact));
            assert!(has_item(knowledge, &ellen));
            assert!(has_item(knowledge, &location));
            assert_eq!(ids_of(knowledge, "fact").len(), 5);
        }

        #[test]
        fn keeps_the_character_of_a_removed_persona() {
            let fixture = analyzed_world();

            let result = fixture.edited(json!([
                { "k": "del", "id": entity_id("persona", "艾琳") }
            ]));

            assert!(has_item(
                &result["knowledge"],
                &entity_id("character", "Aileen")
            ));
        }

        #[test]
        fn rejects_an_unknown_id() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([{ "k": "del", "id": "Eunknown" }]));

            assert_eq!(code_of(result), "not_found");
        }
    }

    mod evidence {
        use super::*;

        #[test]
        fn adds_a_quote_to_an_entity() {
            let fixture = analyzed_world();
            let id = entity_id("term", "星陨剑");

            let result = fixture.edited(json!([
                { "k": "evidence", "id": id, "add": [quote(1, 3, "天罡诀")] }
            ]));

            let entity = item_of(&result["knowledge"], &id);
            assert_eq!(evidence_of(entity), [(1, 1), (1, 3)]);
            assert_eq!(entity["ev"][1]["verified"], true);
        }

        #[test]
        fn adds_a_quote_to_a_fact() {
            let fixture = analyzed_world();
            let id = fact_id("occupation", &entity_id("persona", "艾琳"), None);

            let result = fixture.edited(json!([
                { "k": "evidence", "id": id, "add": [quote(1, 3, "星陨城")] }
            ]));

            assert_eq!(
                evidence_of(item_of(&result["knowledge"], &id)),
                [(1, 1), (1, 3)]
            );
        }

        #[test]
        fn copies_the_entity_into_another_chapter() {
            let fixture = analyzed_world();
            let id = entity_id("term", "星陨剑");

            let result = fixture.edited(json!([
                { "k": "evidence", "id": id, "add": [quote(2, 1, "月影剑再现")] }
            ]));

            let knowledge = &result["knowledge"];
            assert_eq!(evidence_of(item_of(knowledge, &id)), [(1, 1), (2, 1)]);
            assert_eq!(knowledge["analyzed"]["2"]["entities"], 5);
        }

        #[test]
        fn removes_a_quote() {
            let fixture = analyzed_world();
            let id = entity_id("term", "星陨剑");

            let result = fixture.edited(json!([
                { "k": "evidence", "id": id, "remove": [quote(1, 1, "星陨剑出鞘")] }
            ]));

            assert_eq!(item_of(&result["knowledge"], &id)["ev"], json!([]));
        }

        #[test]
        fn rejects_a_quote_absent_from_the_chapter() {
            let fixture = analyzed_world();
            let id = entity_id("term", "星陨剑");

            let result = fixture.edit(json!([
                { "k": "evidence", "id": id, "add": [quote(1, 1, "天罡诀")] }
            ]));

            assert_eq!(code_of(result), "evidence_invalid");
        }

        #[test]
        fn rejects_a_chapter_without_analysis() {
            let fixture = analyzed_world();
            let id = entity_id("term", "星陨剑");

            let result = fixture.edit(json!([
                { "k": "evidence", "id": id, "add": [quote(9, 1, "天罡诀")] }
            ]));

            assert_eq!(code_of(result), "not_found");
        }

        #[test]
        fn rejects_removing_a_quote_that_is_not_there() {
            let fixture = analyzed_world();
            let id = entity_id("term", "星陨剑");

            let result = fixture.edit(json!([
                { "k": "evidence", "id": id, "remove": [quote(1, 2, "月影剑归鞘")] }
            ]));

            assert_eq!(code_of(result), "not_found");
        }

        #[test]
        fn rejects_an_edit_that_adds_and_removes_nothing() {
            let fixture = analyzed_world();
            let id = entity_id("term", "星陨剑");

            let result = fixture.edit(json!([{ "k": "evidence", "id": id }]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_item() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "evidence", "id": "Eunknown", "add": [quote(1, 1, "星陨剑出鞘")] }
            ]));

            assert_eq!(code_of(result), "not_found");
        }
    }

    mod fact {
        use super::*;

        fn kin_fact() -> String {
            fact_id(
                "kin_of",
                &entity_id("persona", "琳儿"),
                Some(&entity_id("persona", "艾琳")),
            )
        }

        #[test]
        fn changes_the_predicate() {
            let fixture = analyzed_world();
            let (lynn, ellen) = (entity_id("persona", "琳儿"), entity_id("persona", "艾琳"));
            let changed = fact_id("ally_of", &lynn, Some(&ellen));

            let result = fixture.edited(json!([
                { "k": "fact", "id": kin_fact(), "pred": "ally_of" }
            ]));

            let knowledge = &result["knowledge"];
            assert!(!has_item(knowledge, &kin_fact()));
            assert_eq!(item_of(knowledge, &changed)["pred"], "ally_of");
            assert_eq!(result["remap"][kin_fact()], changed);
        }

        #[test]
        fn changes_the_subject() {
            let fixture = analyzed_world();
            let (lynn, ellen) = (entity_id("persona", "琳儿"), entity_id("persona", "艾琳"));
            let old = fact_id("occupation", &ellen, None);
            let changed = fact_id("occupation", &lynn, None);

            let result = fixture.edited(json!([{ "k": "fact", "id": old, "subject": lynn }]));

            assert!(!has_item(&result["knowledge"], &old));
            assert_eq!(item_of(&result["knowledge"], &changed)["subject"], lynn);
        }

        #[test]
        fn changes_the_object() {
            let fixture = analyzed_world();
            let (lynn, cloud) = (entity_id("persona", "琳儿"), entity_id("persona", "云舒"));
            let changed = fact_id("kin_of", &lynn, Some(&cloud));

            let result = fixture.edited(json!([
                { "k": "fact", "id": kin_fact(), "object": cloud }
            ]));

            assert!(!has_item(&result["knowledge"], &kin_fact()));
            assert_eq!(item_of(&result["knowledge"], &changed)["object"], cloud);
        }

        #[test]
        fn rejects_a_subject_missing_from_a_chapter() {
            let fixture = analyzed_world();
            let (lynn, location) = (
                entity_id("persona", "琳儿"),
                entity_id("location", "星陨城"),
            );
            let id = fact_id("resides_at", &lynn, Some(&location));

            let result = fixture.edit(json!([
                { "k": "fact", "id": id, "subject": entity_id("persona", "艾琳") }
            ]));

            assert_eq!(code_of(result), "ref_not_found");
        }

        #[test]
        fn rejects_an_edit_that_changes_nothing() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([{ "k": "fact", "id": kin_fact() }]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_predicate() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "fact", "id": kin_fact(), "pred": "loves" }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_a_predicate_of_another_kind() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "fact", "id": kin_fact(), "pred": "occupation" }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_object_on_a_scalar_fact() {
            let fixture = analyzed_world();
            let id = fact_id("occupation", &entity_id("persona", "艾琳"), None);

            let result = fixture.edit(json!([
                { "k": "fact", "id": id, "object": entity_id("persona", "琳儿") }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_fact() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "fact", "id": "Funknown", "pred": "ally_of" }
            ]));

            assert_eq!(code_of(result), "not_found");
        }
    }

    mod merge {
        use super::*;

        fn merge_lynn_into_ellen(fixture: &Fixture) -> Value {
            fixture.edited(json!([{
                "k": "merge",
                "sources": [entity_id("persona", "琳儿")],
                "target": entity_id("persona", "艾琳"),
            }]))
        }

        #[test]
        fn unions_titles_aliases_and_evidence() {
            let fixture = analyzed_world();

            let result = merge_lynn_into_ellen(&fixture);

            let knowledge = &result["knowledge"];
            let ellen = item_of(knowledge, &entity_id("persona", "艾琳"));
            assert_eq!(names_of(&ellen["titles"]), ["勇者", "剑姬"]);
            assert_eq!(names_of(&ellen["aliases"]), ["小艾", "小琳"]);
            assert_eq!(evidence_of(ellen), [(1, 1), (1, 2), (2, 1)]);
            assert!(!has_item(knowledge, &entity_id("persona", "琳儿")));
            assert_eq!(
                result["remap"][entity_id("persona", "琳儿")],
                entity_id("persona", "艾琳")
            );
        }

        #[test]
        fn retargets_the_facts_and_drops_self_links() {
            let fixture = analyzed_world();
            let (lynn, ellen) = (entity_id("persona", "琳儿"), entity_id("persona", "艾琳"));
            let (location, character) = (
                entity_id("location", "星陨城"),
                entity_id("character", "Aileen"),
            );

            let result = merge_lynn_into_ellen(&fixture);

            let knowledge = &result["knowledge"];
            let expected = sorted(vec![
                fact_id("occupation", &ellen, None),
                fact_id("persona_of", &ellen, Some(&character)),
                fact_id("resides_at", &ellen, Some(&location)),
            ]);
            assert_eq!(ids_of(knowledge, "fact"), expected);
            assert_eq!(
                result["remap"][fact_id("resides_at", &lynn, Some(&location))],
                fact_id("resides_at", &ellen, Some(&location))
            );
            assert_eq!(knowledge["analyzed"]["1"]["facts"], 3);
        }

        #[test]
        fn renames_the_source_where_the_target_is_absent() {
            let fixture = analyzed_world();
            let (sword, shadow) = (entity_id("term", "星陨剑"), entity_id("term", "月影剑"));

            let result = fixture.edited(json!([
                { "k": "merge", "sources": [shadow], "target": sword }
            ]));

            let knowledge = &result["knowledge"];
            assert_eq!(
                evidence_of(item_of(knowledge, &sword)),
                [(1, 1), (1, 2), (2, 1)]
            );
            assert!(!has_item(knowledge, &shadow));
            assert_eq!(knowledge["analyzed"]["1"]["entities"], 6);
            assert_eq!(knowledge["analyzed"]["2"]["entities"], 4);
        }

        #[test]
        fn rejects_entities_of_different_types() {
            let fixture = analyzed_world();
            let before = fixture.knowledge();

            let result = fixture.edit(json!([{
                "k": "merge",
                "sources": [entity_id("location", "星陨城")],
                "target": entity_id("term", "月影剑"),
            }]));

            assert_eq!(code_of(result), "invalid_input");
            assert_eq!(fixture.knowledge(), before);
        }

        #[test]
        fn rejects_a_missing_source() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([{
                "k": "merge",
                "sources": ["Eunknown"],
                "target": entity_id("term", "月影剑"),
            }]));

            assert_eq!(code_of(result), "not_found");
        }

        #[test]
        fn rejects_a_missing_target() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([{
                "k": "merge",
                "sources": [entity_id("term", "月影剑")],
                "target": "Eunknown",
            }]));

            assert_eq!(code_of(result), "not_found");
        }

        #[test]
        fn rejects_an_empty_source_list() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([{
                "k": "merge",
                "sources": [],
                "target": entity_id("term", "月影剑"),
            }]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_the_target_as_its_only_source() {
            let fixture = analyzed_world();
            let target = entity_id("term", "月影剑");

            let result = fixture.edit(json!([
                { "k": "merge", "sources": [target], "target": target }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }
    }

    mod props {
        use super::*;

        #[test]
        fn replaces_the_aliases_with_names_from_the_text() {
            let fixture = analyzed_world();
            let id = entity_id("persona", "艾琳");

            let result = fixture.edited(json!([
                { "k": "props", "id": id, "aliases": ["小艾", "月影剑"] }
            ]));

            let ellen = item_of(&result["knowledge"], &id);
            assert_eq!(names_of(&ellen["aliases"]), ["小艾", "月影剑"]);
            assert_eq!(names_of(&ellen["titles"]), ["勇者"]);
        }

        #[test]
        fn clears_the_titles_of_every_chapter() {
            let fixture = analyzed_world();
            let id = entity_id("persona", "琳儿");

            let result = fixture.edited(json!([{ "k": "props", "id": id, "titles": [] }]));

            let lynn = item_of(&result["knowledge"], &id);
            assert_eq!(lynn["titles"], json!([]));
            assert_eq!(names_of(&lynn["aliases"]), ["小琳"]);
        }

        #[test]
        fn rejects_a_name_absent_from_the_text() {
            let fixture = analyzed_world();
            let before = fixture.knowledge();

            let result = fixture.edit(json!([
                { "k": "props", "id": entity_id("persona", "艾琳"), "aliases": ["Ghost"] }
            ]));

            assert_eq!(code_of(result), "text_not_found");
            assert_eq!(fixture.knowledge(), before);
        }

        #[test]
        fn rejects_an_entity_that_is_not_a_persona() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "props", "id": entity_id("term", "星陨剑"), "aliases": [] }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_edit_without_titles_or_aliases() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "props", "id": entity_id("persona", "艾琳") }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_entity() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "props", "id": "Eunknown", "aliases": [] }
            ]));

            assert_eq!(code_of(result), "not_found");
        }
    }

    mod rename {
        use super::*;

        #[test]
        fn renames_an_entity_in_every_chapter() {
            let fixture = analyzed_world();
            let (old, new) = (
                entity_id("location", "星陨城"),
                entity_id("location", "星陨"),
            );
            let ellen = entity_id("persona", "艾琳");

            let result = fixture.edited(json!([{ "k": "rename", "id": old, "name": "星陨" }]));

            let knowledge = &result["knowledge"];
            assert!(!has_item(knowledge, &old));
            assert_eq!(item_of(knowledge, &new)["name"], "星陨");
            assert_eq!(result["remap"][&old], new);
            let moved = fact_id("resides_at", &ellen, Some(&new));
            assert_eq!(item_of(knowledge, &moved)["object"], new);
            assert_eq!(
                result["remap"][fact_id("resides_at", &ellen, Some(&old))],
                moved
            );
            assert_eq!(fixture.knowledge(), *knowledge);
        }

        #[test]
        fn folds_into_an_entity_that_already_has_the_name() {
            let fixture = analyzed_world();
            let (sword, shadow) = (entity_id("term", "星陨剑"), entity_id("term", "月影剑"));

            let result = fixture.edited(json!([
                { "k": "rename", "id": sword, "name": "月影剑" }
            ]));

            let knowledge = &result["knowledge"];
            assert!(!has_item(knowledge, &sword));
            assert_eq!(
                evidence_of(item_of(knowledge, &shadow)),
                [(1, 1), (1, 2), (2, 1)]
            );
            assert_eq!(result["remap"][&sword], shadow);
            assert_eq!(knowledge["analyzed"]["1"]["entities"], 6);
        }

        #[test]
        fn drops_a_link_that_folds_into_itself() {
            let fixture = analyzed_world();
            let (lynn, ellen) = (entity_id("persona", "琳儿"), entity_id("persona", "艾琳"));
            let kin = fact_id("kin_of", &lynn, Some(&ellen));

            let result = fixture.edited(json!([
                { "k": "rename", "id": lynn, "name": "艾琳" }
            ]));

            let knowledge = &result["knowledge"];
            assert!(!has_item(knowledge, &kin));
            assert_eq!(ids_of(knowledge, "fact").len(), 3);
            assert_eq!(
                names_of(&item_of(knowledge, &ellen)["aliases"]),
                ["小琳", "小艾"]
            );
        }

        #[test]
        fn renames_a_persona_to_a_name_absent_from_the_text() {
            let fixture = analyzed_world();
            let old = entity_id("persona", "艾琳");

            let result = fixture.edited(json!([{ "k": "rename", "id": old, "name": "Ellen" }]));

            let renamed = item_of(&result["knowledge"], &entity_id("persona", "Ellen"));
            assert_eq!(renamed["name"], "Ellen");
            assert_eq!(names_of(&renamed["titles"]), ["勇者"]);
        }

        #[test]
        fn writes_only_the_chapters_it_changed() {
            let fixture = analyzed_world();
            let untouched = fixture.file_bytes("src", 1);
            let changed = fixture.file_bytes("src", 0);

            fixture.edited(json!([
                { "k": "rename", "id": entity_id("term", "星陨剑"), "name": "月影剑" }
            ]));

            assert_eq!(fixture.file_bytes("src", 1), untouched);
            assert_ne!(fixture.file_bytes("src", 0), changed);
        }

        #[test]
        fn rejects_a_term_name_absent_from_the_text() {
            let fixture = analyzed_world();
            let before = fixture.knowledge();

            let result = fixture.edit(json!([
                { "k": "rename", "id": entity_id("term", "星陨剑"), "name": "天地" }
            ]));

            assert_eq!(code_of(result), "text_not_found");
            assert_eq!(fixture.knowledge(), before);
        }

        #[test]
        fn rejects_a_name_missing_from_one_of_the_chapters() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "rename", "id": entity_id("term", "月影剑"), "name": "星陨剑" }
            ]));

            assert_eq!(code_of(result), "text_not_found");
        }

        #[test]
        fn rejects_an_empty_name() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "rename", "id": entity_id("term", "星陨剑"), "name": "  " }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_entity() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "rename", "id": "Eunknown", "name": "星陨" }
            ]));

            assert_eq!(code_of(result), "not_found");
        }
    }

    mod retype {
        use super::*;

        #[test]
        fn retypes_an_entity_in_every_chapter() {
            let fixture = analyzed_world();
            let (old, new) = (entity_id("term", "月影剑"), entity_id("skill", "月影剑"));

            let result = fixture.edited(json!([{ "k": "retype", "id": old, "type": "skill" }]));

            let knowledge = &result["knowledge"];
            assert!(!has_item(knowledge, &old));
            assert_eq!(item_of(knowledge, &new)["type"], "skill");
            assert_eq!(evidence_of(item_of(knowledge, &new)), [(1, 2), (2, 1)]);
            assert_eq!(result["remap"][&old], new);
        }

        #[test]
        fn retypes_a_persona_without_titles_or_aliases() {
            let fixture = analyzed_world();
            let (old, new) = (entity_id("persona", "云舒"), entity_id("term", "云舒"));

            let result = fixture.edited(json!([{ "k": "retype", "id": old, "type": "term" }]));

            assert_eq!(item_of(&result["knowledge"], &new)["type"], "term");
        }

        #[test]
        fn refuses_a_persona_with_titles_or_aliases() {
            let fixture = analyzed_world();
            let before = fixture.knowledge();

            for name in ["艾琳", "琳儿"] {
                let result = fixture.edit(json!([
                    { "k": "retype", "id": entity_id("persona", name), "type": "term" }
                ]));

                assert_eq!(code_of(result), "invalid_input");
            }
            assert_eq!(fixture.knowledge(), before);
        }

        #[test]
        fn rejects_an_unknown_type() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "retype", "id": entity_id("term", "月影剑"), "type": "wizard" }
            ]));

            assert_eq!(code_of(result), "invalid_input");
        }

        #[test]
        fn rejects_an_unknown_entity() {
            let fixture = analyzed_world();

            let result = fixture.edit(json!([
                { "k": "retype", "id": "Eunknown", "type": "term" }
            ]));

            assert_eq!(code_of(result), "not_found");
        }
    }
}

mod novel_knowledge_get {
    use super::*;

    #[test]
    fn is_empty_before_any_analysis() {
        let fixture = fixture_of(&WORLD_CHAPTERS, world_script());

        let knowledge = fixture.knowledge();

        assert_eq!(knowledge["lang"], "src");
        assert_eq!(knowledge["items"], json!([]));
        assert_eq!(knowledge["analyzed"], json!({}));
        assert!(
            !knowledge["ontology"]["types"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        assert!(
            !knowledge["ontology"]["predicates"]
                .as_array()
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn lists_every_merged_entity_and_fact() {
        let fixture = analyzed_world();
        let knowledge = fixture.knowledge();

        let mut entities = entity_ids("persona", &["艾琳", "琳儿", "云舒"]);
        entities.extend(entity_ids("character", &["Aileen"]));
        entities.extend(entity_ids("term", &["星陨剑", "月影剑"]));
        entities.extend(entity_ids("location", &["星陨城"]));
        assert_eq!(ids_of(&knowledge, "entity"), sorted(entities));
        assert_eq!(ids_of(&knowledge, "fact").len(), 6);
    }

    #[test]
    fn reports_the_analyzed_chapters() {
        let fixture = analyzed_world();

        let knowledge = fixture.knowledge();

        let analyzed = &knowledge["analyzed"];
        assert_eq!(analyzed.as_object().unwrap().len(), 2);
        assert_eq!(analyzed["1"]["entities"], 7);
        assert_eq!(analyzed["1"]["facts"], 5);
        assert_eq!(analyzed["1"]["stale"], false);
        assert_eq!(analyzed["2"]["entities"], 4);
        assert_eq!(analyzed["2"]["facts"], 2);
        assert_eq!(analyzed["2"]["stale"], false);
        assert!(!analyzed["1"]["at"].as_str().unwrap().is_empty());
    }

    #[test]
    fn merges_the_evidence_of_every_chapter() {
        let fixture = analyzed_world();

        let knowledge = fixture.knowledge();

        let shadow = item_of(&knowledge, &entity_id("term", "月影剑"));
        assert_eq!(evidence_of(shadow), [(1, 2), (2, 1)]);
        assert_eq!(shadow["ev"][0]["q"], "月影剑归鞘");
        assert_eq!(shadow["ev"][0]["verified"], true);
        assert_eq!(shadow["stale"], json!([]));
    }

    #[test]
    fn keeps_the_names_of_a_persona_across_chapters() {
        let fixture = analyzed_world();

        let knowledge = fixture.knowledge();

        let ellen = item_of(&knowledge, &entity_id("persona", "艾琳"));
        assert_eq!(names_of(&ellen["titles"]), ["勇者"]);
        assert_eq!(names_of(&ellen["aliases"]), ["小艾"]);
        let lynn = item_of(&knowledge, &entity_id("persona", "琳儿"));
        assert_eq!(names_of(&lynn["titles"]), ["剑姬"]);
        assert_eq!(names_of(&lynn["aliases"]), ["小琳"]);
    }

    #[test]
    fn links_facts_to_the_ids_of_their_entities() {
        let fixture = analyzed_world();
        let (ellen, location) = (
            entity_id("persona", "艾琳"),
            entity_id("location", "星陨城"),
        );

        let knowledge = fixture.knowledge();

        let residence = item_of(&knowledge, &fact_id("resides_at", &ellen, Some(&location)));
        assert_eq!(residence["pred"], "resides_at");
        assert_eq!(residence["subject"], ellen);
        assert_eq!(residence["object"], location);
        let occupation = item_of(&knowledge, &fact_id("occupation", &ellen, None));
        assert_eq!(occupation["object"], Value::Null);
    }

    #[test]
    fn flags_a_chapter_edited_after_the_analysis() {
        let fixture = analyzed_world();

        fixture.edit_original(0, "全新的第一段");

        let knowledge = fixture.knowledge();
        assert_eq!(knowledge["analyzed"]["1"]["stale"], true);
        assert_eq!(knowledge["analyzed"]["2"]["stale"], false);
        let sword = item_of(&knowledge, &entity_id("term", "星陨剑"));
        assert_eq!(sword["stale"], json!([1]));
        assert_eq!(sword["ev"][0]["verified"], false);
        let shadow = item_of(&knowledge, &entity_id("term", "月影剑"));
        assert_eq!(shadow["stale"], json!([1]));
    }

    #[test]
    fn is_empty_for_a_language_without_analysis() {
        let fixture = analyzed_world();

        let knowledge = fixture.knowledge_in("VI");

        assert_eq!(knowledge["lang"], "VI");
        assert_eq!(knowledge["items"], json!([]));
        assert_eq!(knowledge["analyzed"], json!({}));
    }

    #[test]
    fn rejects_an_unsupported_language() {
        let fixture = analyzed_world();

        for lang in ["vi", "ZH", "SRC", ""] {
            let result = fixture.host.invoke(
                "novel_knowledge_get",
                json!({ "novelId": fixture.novel_id, "lang": lang }),
            );

            assert_eq!(code_of(result), "invalid_input");
        }
    }

    #[test]
    fn rejects_an_unknown_novel() {
        let fixture = analyzed_world();

        let result = fixture.host.invoke(
            "novel_knowledge_get",
            json!({ "novelId": MISSING_ID, "lang": "src" }),
        );

        assert_eq!(code_of(result), "not_found");
    }
}

mod novel_knowledge_stale_accept {
    use super::*;

    #[test]
    fn clears_the_stale_flag_of_the_chapter() {
        let fixture = analyzed_world();
        fixture.edit_original(0, "全新的第一段");

        let accepted = fixture.accept(&[1]).unwrap();

        assert_eq!(accepted["analyzed"]["1"]["stale"], false);
        let sword = item_of(&accepted, &entity_id("term", "星陨剑"));
        assert_eq!(sword["stale"], json!([]));
        assert_eq!(fixture.knowledge(), accepted);
    }

    #[test]
    fn leaves_the_other_stale_chapters_alone() {
        let fixture = analyzed_world();
        fixture.edit_original(0, "全新的第一段");
        fixture.edit_original(1, "全新的第二段");

        let accepted = fixture.accept(&[1]).unwrap();

        assert_eq!(accepted["analyzed"]["1"]["stale"], false);
        assert_eq!(accepted["analyzed"]["2"]["stale"], true);
    }

    #[test]
    fn keeps_the_analysis_itself() {
        let fixture = analyzed_world();
        fixture.edit_original(0, "全新的第一段");

        let accepted = fixture.accept(&[1]).unwrap();

        assert_eq!(accepted["analyzed"]["1"]["entities"], 7);
        assert_eq!(ids_of(&accepted, "entity").len(), 7);
    }

    #[test]
    fn accepts_a_chapter_that_is_up_to_date() {
        let fixture = analyzed_world();
        let before = fixture.knowledge();

        let accepted = fixture.accept(&[2]).unwrap();

        assert_eq!(accepted, before);
    }

    #[test]
    fn rejects_an_empty_chapter_list() {
        let fixture = analyzed_world();

        let result = fixture.accept(&[]);

        assert_eq!(code_of(result), "invalid_input");
    }

    #[test]
    fn rejects_a_chapter_without_analysis() {
        let fixture = analyzed_world();

        let result = fixture.accept(&[1, 9]);

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn rejects_an_unsupported_language() {
        let fixture = analyzed_world();

        let result = fixture.host.invoke(
            "novel_knowledge_stale_accept",
            json!({ "novelId": fixture.novel_id, "lang": "vi", "chapters": [1] }),
        );

        assert_eq!(code_of(result), "invalid_input");
    }

    #[test]
    fn rejects_an_unknown_novel() {
        let fixture = analyzed_world();

        let result = fixture.host.invoke(
            "novel_knowledge_stale_accept",
            json!({ "novelId": MISSING_ID, "lang": "src", "chapters": [1] }),
        );

        assert_eq!(code_of(result), "not_found");
    }
}
