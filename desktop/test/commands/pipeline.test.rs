use crate::features::pipeline::analyzer::CandidateJob;
use crate::features::pipeline::analyzer::FactsJob;
use crate::testing::analyzer::Script as AnalysisScript;
use crate::testing::analyzer::ScriptedAnalyzer;
use crate::testing::analyzer::analysis_request;
use crate::testing::analyzer::persona_draft;
use crate::testing::host::CommandHost;
use crate::testing::host::CommandRun;
use crate::testing::novels::CHAPTER_CONTENT;
use crate::testing::novels::CHAPTER_TITLE;
use crate::testing::novels::VIETNAMESE;
use crate::testing::novels::chapter_id_at;
use crate::testing::novels::chapters_of;
use crate::testing::novels::code_of;
use crate::testing::novels::import_chapters;
use crate::testing::novels::import_mockup;
use crate::testing::novels::import_translated_mockup;
use crate::testing::novels::novel_id_of;
use crate::testing::novels::workspace_host;
use crate::testing::translator::Script;
use crate::testing::translator::ScriptedTranslator;
use serde_json::Value;
use serde_json::json;
use std::sync::Arc;

const FIRST_CHAPTER_WORD: &str = "第一章";
const MISSING_ID: i64 = 999;
const UNHONOURED_DST: &str = "xyz";

struct Fixture {
    chapter_id: String,
    host: CommandHost,
    novel_id: i64,
    translator: Arc<ScriptedTranslator>,
}

impl Fixture {
    fn start(&self, request: Value) -> CommandRun {
        self.host.run_pipeline(request)
    }

    fn translate(&self) -> CommandRun {
        self.start(request_for(
            self.novel_id,
            "VI",
            &[self.chapter_id.as_str()],
        ))
    }
}

fn add_entry(fixture: &Fixture, target: &str, src: &str, dst: &str) {
    fixture
        .host
        .invoke(
            "novel_translation_dict_add",
            json!({
                "novelId": fixture.novel_id,
                "target": target,
                "input": { "src": src, "dst": dst, "type": "term" },
            }),
        )
        .unwrap();
}

fn chapter_of(fixture: &Fixture, target: &str) -> Value {
    translation_of(fixture, target)["chapters"][fixture.chapter_id.as_str()].clone()
}

fn dict_warning(fixture: &Fixture, entry_id: i64) -> Value {
    json!({
        "kind": "dict",
        "chapterId": fixture.chapter_id,
        "n": 1,
        "entryId": entry_id,
    })
}

fn finished_pipeline(run: &CommandRun) -> &Value {
    &run.events.last().unwrap()["pipeline"]
}

fn fixture_with(script: Script, translated: bool) -> Fixture {
    let (host, _) = workspace_host();
    let translator = ScriptedTranslator::new(script);
    host.manage_pipeline(translator.clone());
    let summary = match translated {
        true => import_translated_mockup(&host, &[(CHAPTER_TITLE, CHAPTER_CONTENT)]),
        false => import_mockup(&host),
    };
    let novel_id = novel_id_of(&summary);
    let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);
    Fixture {
        chapter_id,
        host,
        novel_id,
        translator,
    }
}

fn request_for(novel_id: i64, target: &str, chapter_ids: &[&str]) -> Value {
    let tasks: Vec<Value> = chapter_ids
        .iter()
        .map(|chapter_id| json!({ "chapterId": chapter_id }))
        .collect();
    json!({ "novelId": novel_id, "target": target, "tasks": tasks })
}

fn task_statuses(run: &CommandRun) -> Vec<&str> {
    run.events
        .iter()
        .filter(|event| event["type"] == "task")
        .map(|event| event["task"]["status"].as_str().unwrap())
        .collect()
}

fn translated_fixture(script: Script) -> Fixture {
    fixture_with(script, true)
}

fn translation_of(fixture: &Fixture, target: &str) -> Value {
    fixture
        .host
        .invoke(
            "novel_translation_get",
            json!({ "novelId": fixture.novel_id, "target": target }),
        )
        .unwrap()
}

fn type_names(run: &CommandRun) -> Vec<&str> {
    run.events
        .iter()
        .map(|event| event["type"].as_str().unwrap())
        .collect()
}

fn untranslated_fixture(script: Script) -> Fixture {
    fixture_with(script, false)
}

mod pipeline_history_clear {
    use super::*;

    #[test]
    fn removes_the_finished_pipelines() {
        let fixture = untranslated_fixture(Script::Prefixing);
        fixture.translate();

        let removed = fixture.host.invoke("pipeline_history_clear", json!({}));
        let history = fixture.host.invoke("pipeline_history_list", json!({}));

        assert_eq!(removed, Ok(json!(1)));
        assert_eq!(history, Ok(json!([])));
    }
}

mod pipeline_history_list {
    use super::*;

    fn history_of(fixture: &Fixture, filter: Value) -> Value {
        fixture
            .host
            .invoke("pipeline_history_list", filter)
            .unwrap()
    }

    #[test]
    fn is_empty_before_any_pipeline_runs() {
        let fixture = untranslated_fixture(Script::Prefixing);

        let history = history_of(&fixture, json!({}));

        assert_eq!(history, json!([]));
    }

    #[test]
    fn lists_the_finished_pipeline_of_the_novel() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let run = fixture.translate();

        let history = history_of(&fixture, json!({ "novelId": fixture.novel_id }));

        assert_eq!(history, json!([finished_pipeline(&run)]));
        assert_eq!(history[0]["status"], "completed");
        assert_eq!(history[0]["tasks"][0]["chapterId"], fixture.chapter_id);
    }

    #[test]
    fn filters_out_the_pipelines_of_other_novels() {
        let fixture = untranslated_fixture(Script::Prefixing);
        fixture.translate();

        let history = history_of(&fixture, json!({ "novelId": MISSING_ID }));

        assert_eq!(history, json!([]));
    }

    #[test]
    fn rejects_an_owner_given_twice() {
        let fixture = untranslated_fixture(Script::Prefixing);

        let result = fixture.host.invoke(
            "pipeline_history_list",
            json!({ "novelId": 1, "projectId": 1 }),
        );

        assert_eq!(code_of(result), "invalid_input");
    }
}

mod pipeline_log_list {
    use super::*;

    #[test]
    fn lists_what_the_run_logged() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let run = fixture.translate();
        let pipeline_id = finished_pipeline(&run)["id"].clone();

        let logs = fixture
            .host
            .invoke("pipeline_log_list", json!({ "pipelineId": pipeline_id }))
            .unwrap();

        let texts: Vec<&str> = logs
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["text"].as_str().unwrap())
            .collect();
        assert!(texts.iter().any(|text| text.starts_with("translating")));
        assert!(texts.iter().any(|text| text.starts_with("saved the VI")));
    }

    #[test]
    fn is_empty_for_an_unknown_pipeline() {
        let fixture = untranslated_fixture(Script::Prefixing);

        let logs = fixture
            .host
            .invoke("pipeline_log_list", json!({ "pipelineId": MISSING_ID }));

        assert_eq!(logs, Ok(json!([])));
    }
}

mod pipeline_start {
    use super::*;

    #[test]
    fn emits_started_task_and_finished_in_order() {
        let fixture = untranslated_fixture(Script::Prefixing);

        let run = fixture.translate();

        assert_eq!(type_names(&run), ["started", "task", "task", "finished"]);
        assert_eq!(task_statuses(&run), ["running", "completed"]);
        assert_eq!(run.events[0]["pipeline"]["status"], "running");
        let finished = finished_pipeline(&run);
        assert_eq!(finished["status"], "completed");
        assert_eq!(finished["total"], 1);
        assert_eq!(finished["done"], 1);
        assert_eq!(finished["failed"], 0);
        assert_eq!(finished["tasks"][0]["progress"], 100);
    }

    #[test]
    fn returns_the_snapshot_of_the_started_pipeline() {
        let fixture = untranslated_fixture(Script::Prefixing);

        let run = fixture.translate();

        let snapshot = run.result.as_ref().unwrap();
        assert_eq!(snapshot["id"], run.events[0]["pipeline"]["id"]);
        assert_eq!(snapshot["kind"], "translation");
        assert_eq!(snapshot["target"], "VI");
        assert_eq!(snapshot["novelId"], fixture.novel_id);
        assert_eq!(snapshot["projectId"], Value::Null);
        assert_eq!(snapshot["total"], 1);
        assert_eq!(snapshot["tasks"][0]["chapterId"], fixture.chapter_id);
    }

    #[test]
    fn emits_task_events_for_every_chapter() {
        let (host, _) = workspace_host();
        let translator = ScriptedTranslator::new(Script::Prefixing);
        host.manage_pipeline(translator);
        let summary = import_chapters(&host, &[("A", "甲"), ("B", "乙"), ("C", "丙")]);
        let novel_id = novel_id_of(&summary);
        let chapters = chapters_of(&host, novel_id);
        let ids: Vec<String> = (0..3)
            .map(|index| chapter_id_at(&chapters, index))
            .collect();
        let borrowed: Vec<&str> = ids.iter().map(String::as_str).collect();

        let run = host.run_pipeline(request_for(novel_id, "VI", &borrowed));

        let types = type_names(&run);
        assert_eq!(types.first(), Some(&"started"));
        assert_eq!(types.last(), Some(&"finished"));
        assert_eq!(types.iter().filter(|name| **name == "task").count(), 6);
        let finished = finished_pipeline(&run);
        assert_eq!(finished["status"], "completed");
        assert_eq!(finished["done"], 3);
        let translated = host
            .invoke(
                "novel_translation_get",
                json!({ "novelId": novel_id, "target": "VI" }),
            )
            .unwrap();
        assert_eq!(translated["chapters"].as_object().unwrap().len(), 3);
        assert_eq!(translated["chapters"][ids[1].as_str()]["title"], "[VI] B");
    }

    #[test]
    fn saves_the_translated_chapter() {
        let fixture = untranslated_fixture(Script::Prefixing);

        fixture.translate();

        let translation = translation_of(&fixture, "VI");
        let paragraph = &translation["chapters"][fixture.chapter_id.as_str()]["paragraphs"][0];
        assert_eq!(
            translation["chapters"][fixture.chapter_id.as_str()]["title"],
            format!("[VI] {CHAPTER_TITLE}")
        );
        assert_eq!(paragraph["text"], format!("[VI] {CHAPTER_CONTENT}"));
        assert_eq!(paragraph["n"], 1);
        assert_eq!(paragraph["note"], "");
        let original = fixture
            .host
            .invoke(
                "novel_chapter_read",
                json!({ "novelId": fixture.novel_id, "chapterId": fixture.chapter_id }),
            )
            .unwrap();
        assert_eq!(paragraph["originalHashcheck"], original[0]["hashcheck"]);
        assert_eq!(translation["warnings"], json!([]));
    }

    #[test]
    fn leaves_the_other_target_untranslated() {
        let fixture = untranslated_fixture(Script::Prefixing);

        fixture.translate();

        assert_eq!(translation_of(&fixture, "EN")["chapters"], json!({}));
    }

    #[test]
    fn accepts_the_target_in_lower_case() {
        let fixture = untranslated_fixture(Script::Prefixing);

        let run = fixture.start(request_for(
            fixture.novel_id,
            "en",
            &[fixture.chapter_id.as_str()],
        ));

        assert_eq!(finished_pipeline(&run)["target"], "EN");
        assert_eq!(chapter_of(&fixture, "EN")["title"], "[EN] 这是第一章");
    }

    #[test]
    fn hands_the_chapter_guidelines_and_dictionary_over() {
        let fixture = untranslated_fixture(Script::Prefixing);
        fixture
            .host
            .invoke(
                "novel_translation_guidelines_save",
                json!({ "novelId": fixture.novel_id, "target": "VI", "text": "keep names" }),
            )
            .unwrap();
        add_entry(&fixture, "VI", FIRST_CHAPTER_WORD, "chương 1");
        add_entry(&fixture, "EN", FIRST_CHAPTER_WORD, "chapter 1");

        fixture.translate();

        let jobs = fixture.translator.jobs();
        assert_eq!(jobs.len(), 1);
        assert_eq!(jobs[0].target, "VI");
        assert_eq!(jobs[0].passage, None);
        assert_eq!(jobs[0].title, CHAPTER_TITLE);
        assert_eq!(jobs[0].paragraphs, [CHAPTER_CONTENT]);
        assert_eq!(jobs[0].guidelines, "keep names");
        assert_eq!(jobs[0].dict.len(), 1);
        assert_eq!(jobs[0].dict[0].dst, "chương 1");
    }

    #[test]
    fn warns_when_the_translation_ignores_the_dictionary() {
        let fixture = untranslated_fixture(Script::Prefixing);
        add_entry(&fixture, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);

        fixture.translate();

        assert_eq!(
            translation_of(&fixture, "VI")["warnings"],
            json!([dict_warning(&fixture, 1)])
        );
    }

    #[test]
    fn does_not_warn_when_the_translation_honours_it() {
        let fixture = untranslated_fixture(Script::Honouring);
        add_entry(&fixture, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);

        fixture.translate();

        let paragraph = &chapter_of(&fixture, "VI")["paragraphs"][0];
        assert_eq!(
            paragraph["text"],
            format!("[VI] {CHAPTER_CONTENT} {UNHONOURED_DST}")
        );
        assert_eq!(translation_of(&fixture, "VI")["warnings"], json!([]));
    }

    #[test]
    fn clears_a_dict_warning_once_translation_honours_it() {
        let fixture = translated_fixture(Script::Honouring);
        add_entry(&fixture, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);
        assert_eq!(
            translation_of(&fixture, "VI")["warnings"],
            json!([dict_warning(&fixture, 1)])
        );

        fixture.translate();

        assert_eq!(translation_of(&fixture, "VI")["warnings"], json!([]));
        let paragraph = &chapter_of(&fixture, "VI")["paragraphs"][0];
        assert!(paragraph["text"].as_str().unwrap().contains(UNHONOURED_DST));
    }

    #[test]
    fn keeps_a_dict_warning_when_translation_ignores_it() {
        let fixture = translated_fixture(Script::Prefixing);
        add_entry(&fixture, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);

        fixture.translate();

        let paragraph = &chapter_of(&fixture, "VI")["paragraphs"][0];
        assert_eq!(paragraph["text"], format!("[VI] {CHAPTER_CONTENT}"));
        assert_eq!(
            translation_of(&fixture, "VI")["warnings"],
            json!([dict_warning(&fixture, 1)])
        );
    }

    #[test]
    fn forgets_a_dismissed_dict_warning_for_new_text() {
        let fixture = translated_fixture(Script::Prefixing);
        add_entry(&fixture, "VI", FIRST_CHAPTER_WORD, UNHONOURED_DST);
        fixture
            .host
            .invoke(
                "novel_translation_entry_dismiss",
                json!({
                    "novelId": fixture.novel_id,
                    "target": "VI",
                    "chapterId": fixture.chapter_id,
                    "n": 1,
                    "entryId": 1,
                }),
            )
            .unwrap();
        assert_eq!(translation_of(&fixture, "VI")["warnings"], json!([]));

        fixture.translate();

        assert_eq!(
            translation_of(&fixture, "VI")["warnings"],
            json!([dict_warning(&fixture, 1)])
        );
    }

    #[test]
    fn keeps_the_note_of_the_translated_passage() {
        let fixture = translated_fixture(Script::Prefixing);
        fixture
            .host
            .invoke(
                "novel_translation_note_save",
                json!({
                    "novelId": fixture.novel_id,
                    "target": "VI",
                    "chapterId": fixture.chapter_id,
                    "n": 1,
                    "text": "check tone",
                }),
            )
            .unwrap();

        fixture.translate();

        let paragraph = &chapter_of(&fixture, "VI")["paragraphs"][0];
        assert_eq!(paragraph["text"], format!("[VI] {CHAPTER_CONTENT}"));
        assert_eq!(paragraph["note"], "check tone");
    }

    #[test]
    fn retranslates_a_passage_clearing_source_warning() {
        let fixture = translated_fixture(Script::Prefixing);
        fixture
            .host
            .invoke(
                "novel_paragraph_update",
                json!({
                    "novelId": fixture.novel_id,
                    "chapterId": fixture.chapter_id,
                    "n": 1,
                    "text": "这是修改后的内容",
                }),
            )
            .unwrap();
        assert_eq!(
            translation_of(&fixture, "VI")["warnings"][0]["kind"],
            "source"
        );
        let request = json!({
            "novelId": fixture.novel_id,
            "target": "VI",
            "tasks": [{ "chapterId": fixture.chapter_id, "passage": 1 }],
        });

        let run = fixture.start(request);

        assert_eq!(finished_pipeline(&run)["status"], "completed");
        let jobs = fixture.translator.jobs();
        assert_eq!(jobs[0].passage, Some(1));
        assert_eq!(jobs[0].paragraphs, ["这是修改后的内容"]);
        let translation = translation_of(&fixture, "VI");
        let chapter = &translation["chapters"][fixture.chapter_id.as_str()];
        assert_eq!(chapter["title"], VIETNAMESE.title);
        assert_eq!(chapter["paragraphs"][0]["text"], "[VI] 这是修改后的内容");
        assert_eq!(translation["warnings"], json!([]));
    }

    #[test]
    fn fails_the_task_when_the_run_has_extra_paragraphs() {
        let fixture = untranslated_fixture(Script::TooManyParagraphs);

        let run = fixture.translate();

        assert_eq!(type_names(&run), ["started", "task", "task", "finished"]);
        assert_eq!(task_statuses(&run), ["running", "failed"]);
        let failed = &run.events[2]["task"];
        assert_eq!(
            failed["error"],
            "the run has more paragraphs than the original chapter"
        );
        let finished = finished_pipeline(&run);
        assert_eq!(finished["status"], "failed");
        assert_eq!(finished["done"], 0);
        assert_eq!(finished["failed"], 1);
        assert_eq!(translation_of(&fixture, "VI")["chapters"], json!({}));
    }

    #[test]
    fn keeps_the_old_translation_when_the_run_fails() {
        let fixture = translated_fixture(Script::TooManyParagraphs);

        let run = fixture.translate();

        assert_eq!(finished_pipeline(&run)["status"], "failed");
        let chapter = chapter_of(&fixture, "VI");
        assert_eq!(chapter["title"], VIETNAMESE.title);
        assert_eq!(chapter["paragraphs"][0]["text"], VIETNAMESE.content);
    }

    #[test]
    fn fails_the_task_with_the_translator_error() {
        let fixture = untranslated_fixture(Script::Failure("agent exploded".to_string()));

        let run = fixture.translate();

        assert_eq!(task_statuses(&run), ["running", "failed"]);
        assert_eq!(run.events[2]["task"]["error"], "agent exploded");
        assert_eq!(finished_pipeline(&run)["status"], "failed");
        assert_eq!(translation_of(&fixture, "VI")["chapters"], json!({}));
    }

    #[test]
    fn rejects_a_request_without_an_owner() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let request = json!({
            "target": "VI",
            "tasks": [{ "chapterId": fixture.chapter_id }],
        });

        let run = fixture.start(request);

        assert_eq!(code_of(run.result), "invalid_input");
        assert!(run.events.is_empty());
        assert!(fixture.translator.jobs().is_empty());
    }

    #[test]
    fn rejects_a_request_with_both_owners() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let request = json!({
            "novelId": fixture.novel_id,
            "projectId": 1,
            "target": "VI",
            "tasks": [{ "chapterId": fixture.chapter_id }],
        });

        let run = fixture.start(request);

        assert_eq!(code_of(run.result), "invalid_input");
        assert!(run.events.is_empty());
    }

    #[test]
    fn rejects_a_project_owner() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let request = json!({
            "projectId": 1,
            "target": "VI",
            "tasks": [{ "chapterId": fixture.chapter_id }],
        });

        let run = fixture.start(request);

        assert_eq!(code_of(run.result), "invalid_input");
        assert!(run.events.is_empty());
    }

    #[test]
    fn rejects_a_request_without_target() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let request = json!({
            "novelId": fixture.novel_id,
            "tasks": [{ "chapterId": fixture.chapter_id }],
        });

        let run = fixture.start(request);

        assert_eq!(code_of(run.result), "invalid_input");
        assert!(run.events.is_empty());
        assert!(fixture.translator.jobs().is_empty());
    }

    #[test]
    fn takes_the_target_from_params_when_missing() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let request = json!({
            "novelId": fixture.novel_id,
            "params": { "target": "EN" },
            "tasks": [{ "chapterId": fixture.chapter_id }],
        });

        let run = fixture.start(request);

        assert_eq!(finished_pipeline(&run)["target"], "EN");
    }

    #[test]
    fn rejects_unsupported_targets() {
        let fixture = untranslated_fixture(Script::Prefixing);

        for target in ["ZH", "FR", ""] {
            let request = request_for(fixture.novel_id, target, &[fixture.chapter_id.as_str()]);

            let run = fixture.start(request);

            assert_eq!(code_of(run.result), "invalid_input");
            assert!(run.events.is_empty());
        }
    }

    #[test]
    fn rejects_params_that_are_not_an_object() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let request = json!({
            "novelId": fixture.novel_id,
            "target": "VI",
            "params": "text",
            "tasks": [{ "chapterId": fixture.chapter_id }],
        });

        let run = fixture.start(request);

        assert_eq!(code_of(run.result), "invalid_input");
    }

    #[test]
    fn rejects_an_unsupported_kind() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let request = json!({
            "kind": "unknown",
            "novelId": fixture.novel_id,
            "target": "VI",
            "tasks": [{ "chapterId": fixture.chapter_id }],
        });

        let run = fixture.start(request);

        assert_eq!(code_of(run.result), "invalid_input");
        assert!(run.events.is_empty());
    }

    #[test]
    fn rejects_a_request_without_tasks() {
        let fixture = untranslated_fixture(Script::Prefixing);

        let run = fixture.start(request_for(fixture.novel_id, "VI", &[]));

        assert_eq!(code_of(run.result), "invalid_input");
        assert!(run.events.is_empty());
    }

    #[test]
    fn rejects_the_same_task_twice() {
        let fixture = untranslated_fixture(Script::Prefixing);
        let chapter_id = fixture.chapter_id.as_str();

        let run = fixture.start(request_for(
            fixture.novel_id,
            "VI",
            &[chapter_id, chapter_id],
        ));

        assert_eq!(code_of(run.result), "invalid_input");
        assert!(run.events.is_empty());
    }

    #[test]
    fn rejects_an_unknown_chapter() {
        let fixture = untranslated_fixture(Script::Prefixing);

        let run = fixture.start(request_for(fixture.novel_id, "VI", &["missing"]));

        assert_eq!(code_of(run.result), "not_found");
        assert!(run.events.is_empty());
    }

    #[test]
    fn rejects_a_passage_outside_the_chapter() {
        let fixture = untranslated_fixture(Script::Prefixing);

        for passage in [0, 2] {
            let request = json!({
                "novelId": fixture.novel_id,
                "target": "VI",
                "tasks": [{ "chapterId": fixture.chapter_id, "passage": passage }],
            });

            let run = fixture.start(request);

            assert_eq!(code_of(run.result), "invalid_input");
            assert!(run.events.is_empty());
        }
    }

    #[test]
    fn rejects_an_unknown_novel() {
        let fixture = untranslated_fixture(Script::Prefixing);

        let run = fixture.start(request_for(
            MISSING_ID,
            "VI",
            &[fixture.chapter_id.as_str()],
        ));

        assert_eq!(code_of(run.result), "not_found");
        assert!(run.events.is_empty());
    }

    #[test]
    fn leaves_no_history_for_a_rejected_request() {
        let fixture = untranslated_fixture(Script::Prefixing);

        fixture.start(request_for(fixture.novel_id, "VI", &["missing"]));

        let history = fixture.host.invoke("pipeline_history_list", json!({}));
        assert_eq!(history, Ok(json!([])));
    }
}

mod pipeline_start_analysis {
    use super::*;

    const BOOM: &str = "agent exploded";
    const CHAPTERS: [(&str, &str); 3] = [("A", "甲"), ("B", "乙"), ("C", "丙")];

    struct Analysis {
        analyzer: Arc<ScriptedAnalyzer>,
        chapter_ids: Vec<String>,
        host: CommandHost,
        novel_id: i64,
    }

    impl Analysis {
        fn ids(&self, indexes: &[usize]) -> Vec<&str> {
            indexes
                .iter()
                .map(|index| self.chapter_ids[*index].as_str())
                .collect()
        }

        fn knowledge(&self, lang: &str) -> Value {
            self.host
                .invoke(
                    "novel_knowledge_get",
                    json!({ "novelId": self.novel_id, "lang": lang }),
                )
                .unwrap()
        }

        fn novel_analyzed(&self) -> Value {
            let listed = self.host.invoke("novel_list", json!({})).unwrap();
            listed[0]["analyzed"].clone()
        }

        fn rejection_of(&self, request: Value) -> String {
            let run = self.host.run_pipeline(request);
            assert!(run.events.is_empty());
            assert!(self.analyzer.candidate_jobs().is_empty());
            let history = self.host.invoke("pipeline_history_list", json!({}));
            assert_eq!(history, Ok(json!([])));
            code_of(run.result)
        }

        fn run(&self, lang: &str, batches: &[&[&str]]) -> CommandRun {
            self.host
                .run_pipeline(analysis_request(self.novel_id, lang, batches))
        }

        fn run_all(&self, lang: &str) -> CommandRun {
            self.run(lang, &[&self.ids(&[0, 1, 2])])
        }
    }

    fn analysis_with(script: AnalysisScript) -> Analysis {
        let (host, _) = workspace_host();
        let analyzer = ScriptedAnalyzer::new(script);
        host.manage_analysis(analyzer.clone());
        let novel_id = novel_id_of(&import_chapters(&host, &CHAPTERS));
        let chapters = chapters_of(&host, novel_id);
        let chapter_ids = (0..CHAPTERS.len())
            .map(|index| chapter_id_at(&chapters, index))
            .collect();
        Analysis {
            analyzer,
            chapter_ids,
            host,
            novel_id,
        }
    }

    fn known_names(job: &CandidateJob) -> Vec<&str> {
        job.known
            .iter()
            .map(|entity| entity.name.as_str())
            .collect()
    }

    fn persona_analysis() -> Analysis {
        analysis_with(AnalysisScript::Fixed(persona_draft()))
    }

    fn titles_of(jobs: &[FactsJob]) -> Vec<&str> {
        let mut titles: Vec<&str> = jobs.iter().map(|job| job.title.as_str()).collect();
        titles.sort();
        titles
    }

    #[test]
    fn emits_started_task_and_finished_in_order() {
        let analysis = persona_analysis();

        let run = analysis.run_all("src");

        let types = type_names(&run);
        assert_eq!(types.first(), Some(&"started"));
        assert_eq!(types.last(), Some(&"finished"));
        assert!(types[1..types.len() - 1].iter().all(|name| *name == "task"));
        let statuses = task_statuses(&run);
        assert_eq!(statuses.first(), Some(&"running"));
        assert_eq!(statuses.last(), Some(&"completed"));
        assert_eq!(run.events[0]["pipeline"]["status"], "running");
        let finished = finished_pipeline(&run);
        assert_eq!(finished["status"], "completed");
        assert_eq!(finished["total"], 1);
        assert_eq!(finished["done"], 1);
        assert_eq!(finished["failed"], 0);
        assert_eq!(finished["tasks"][0]["progress"], 100);
    }

    #[test]
    fn returns_the_snapshot_of_the_started_pipeline() {
        let analysis = persona_analysis();

        let run = analysis.run_all("src");

        let snapshot = run.result.as_ref().unwrap();
        assert_eq!(snapshot["id"], run.events[0]["pipeline"]["id"]);
        assert_eq!(snapshot["kind"], "analysis");
        assert_eq!(snapshot["target"], "src");
        assert_eq!(snapshot["novelId"], analysis.novel_id);
        assert_eq!(snapshot["projectId"], Value::Null);
        assert_eq!(snapshot["total"], 1);
        let subtasks = snapshot["tasks"][0]["subtasks"].as_array().unwrap();
        let ids: Vec<&str> = subtasks
            .iter()
            .map(|subtask| subtask["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, analysis.ids(&[0, 1, 2]));
    }

    #[test]
    fn completes_every_subtask_of_the_batch() {
        let analysis = persona_analysis();

        let run = analysis.run_all("src");

        let subtasks = finished_pipeline(&run)["tasks"][0]["subtasks"].clone();
        let statuses: Vec<&str> = subtasks
            .as_array()
            .unwrap()
            .iter()
            .map(|subtask| subtask["status"].as_str().unwrap())
            .collect();
        assert_eq!(statuses, ["completed", "completed", "completed"]);
    }

    #[test]
    fn runs_every_batch_as_a_task() {
        let analysis = persona_analysis();

        let run = analysis.run("src", &[&analysis.ids(&[0, 1]), &analysis.ids(&[2])]);

        let finished = finished_pipeline(&run);
        assert_eq!(finished["status"], "completed");
        assert_eq!(finished["total"], 2);
        assert_eq!(finished["done"], 2);
        assert_eq!(
            analysis.knowledge("src")["analyzed"]
                .as_object()
                .unwrap()
                .len(),
            3
        );
        assert_eq!(analysis.analyzer.candidate_jobs().len(), 2);
    }

    #[test]
    fn saves_the_chapters_the_knowledge_view_reads() {
        let analysis = persona_analysis();

        analysis.run_all("src");

        let knowledge = analysis.knowledge("src");
        for seq in ["1", "2", "3"] {
            let chapter = &knowledge["analyzed"][seq];
            assert_eq!(chapter["entities"], 2);
            assert_eq!(chapter["facts"], 2);
            assert_eq!(chapter["stale"], false);
        }
        assert_eq!(knowledge["items"].as_array().unwrap().len(), 4);
        assert_eq!(knowledge["lang"], "src");
    }

    #[test]
    fn counts_the_analyzed_chapters_of_the_novel() {
        let analysis = persona_analysis();
        assert_eq!(
            analysis.novel_analyzed(),
            json!({ "src": 0, "VI": 0, "EN": 0 })
        );

        analysis.run("src", &[&analysis.ids(&[0, 2])]);

        assert_eq!(
            analysis.novel_analyzed(),
            json!({ "src": 2, "VI": 0, "EN": 0 })
        );
    }

    #[test]
    fn hands_the_chapter_texts_to_the_analyzer() {
        let analysis = persona_analysis();

        analysis.run("src", &[&analysis.ids(&[0, 1])]);

        let jobs = analysis.analyzer.candidate_jobs();
        assert_eq!(jobs.len(), 1);
        assert_eq!(jobs[0].lang, "src");
        let titles: Vec<&str> = jobs[0]
            .chapters
            .iter()
            .map(|chapter| chapter.title.as_str())
            .collect();
        assert_eq!(titles, ["A", "B"]);
        assert_eq!(jobs[0].chapters[1].paragraphs, ["乙"]);
        assert_eq!(jobs[0].chapters[1].seq, 2);
        assert!(jobs[0].known.is_empty());
        let facts = analysis.analyzer.facts_jobs();
        assert_eq!(titles_of(&facts), ["A", "B"]);
        assert_eq!(facts[0].lang, "src");
        assert_eq!(facts[0].entities.len(), 2);
    }

    #[test]
    fn hands_over_the_entities_of_earlier_chapters() {
        let analysis = persona_analysis();
        analysis.run("src", &[&analysis.ids(&[0])]);

        analysis.run("src", &[&analysis.ids(&[1])]);

        let jobs = analysis.analyzer.candidate_jobs();
        assert!(jobs[0].known.is_empty());
        assert_eq!(known_names(&jobs[1]), ["艾琳"]);
        assert_eq!(jobs[1].known[0].kind, "persona");
        assert_eq!(jobs[1].known[0].titles, ["勇者"]);
        assert_eq!(jobs[1].known[0].aliases, ["小艾"]);
        assert_eq!(jobs[1].known[0].character.as_deref(), Some("Aileen"));
    }

    #[test]
    fn skips_the_facts_of_a_chapter_without_entities() {
        let analysis = analysis_with(AnalysisScript::Empty);

        let run = analysis.run_all("src");

        assert_eq!(finished_pipeline(&run)["status"], "completed");
        assert!(analysis.analyzer.facts_jobs().is_empty());
        let knowledge = analysis.knowledge("src");
        assert_eq!(knowledge["items"], json!([]));
        assert_eq!(knowledge["analyzed"]["2"]["entities"], 0);
        assert_eq!(analysis.novel_analyzed()["src"], 3);
    }

    #[test]
    fn analyzes_the_translated_text() {
        let (host, _) = workspace_host();
        let analyzer = ScriptedAnalyzer::new(AnalysisScript::Fixed(persona_draft()));
        host.manage_analysis(analyzer.clone());
        let summary = import_translated_mockup(&host, &[(CHAPTER_TITLE, CHAPTER_CONTENT)]);
        let novel_id = novel_id_of(&summary);
        let chapter_id = chapter_id_at(&chapters_of(&host, novel_id), 0);

        let run = host.run_pipeline(analysis_request(novel_id, "VI", &[&[chapter_id.as_str()]]));

        assert_eq!(finished_pipeline(&run)["target"], "VI");
        assert_eq!(finished_pipeline(&run)["status"], "completed");
        assert_eq!(
            analyzer.candidate_jobs()[0].chapters[0].paragraphs,
            [VIETNAMESE.content]
        );
        let listed = host.invoke("novel_list", json!({})).unwrap();
        assert_eq!(listed[0]["analyzed"], json!({ "src": 0, "VI": 1, "EN": 0 }));
        let knowledge = host
            .invoke(
                "novel_knowledge_get",
                json!({ "novelId": novel_id, "lang": "VI" }),
            )
            .unwrap();
        assert_eq!(knowledge["analyzed"]["1"]["entities"], 2);
    }

    #[test]
    fn keeps_the_other_chapters_when_one_fails() {
        let analysis = analysis_with(AnalysisScript::FactsFailure {
            draft: persona_draft(),
            message: BOOM.to_string(),
            title: "B",
        });

        let run = analysis.run_all("src");

        assert_eq!(task_statuses(&run).last(), Some(&"failed"));
        let finished = finished_pipeline(&run);
        assert_eq!(finished["status"], "failed");
        assert_eq!(finished["done"], 0);
        assert_eq!(finished["failed"], 1);
        assert_eq!(
            finished["tasks"][0]["error"],
            format!("1 of 3 chapters failed: {BOOM}")
        );
        let knowledge = analysis.knowledge("src");
        let saved: Vec<&String> = knowledge["analyzed"].as_object().unwrap().keys().collect();
        assert_eq!(saved, ["1", "3"]);
        assert_eq!(analysis.novel_analyzed()["src"], 2);
    }

    #[test]
    fn marks_the_subtask_that_failed() {
        let analysis = analysis_with(AnalysisScript::FactsFailure {
            draft: persona_draft(),
            message: BOOM.to_string(),
            title: "B",
        });

        let run = analysis.run_all("src");

        let subtasks = &finished_pipeline(&run)["tasks"][0]["subtasks"];
        assert_eq!(subtasks[0]["status"], "completed");
        assert_eq!(subtasks[1]["status"], "failed");
        assert_eq!(subtasks[1]["error"], BOOM);
        assert_eq!(subtasks[2]["status"], "completed");
    }

    #[test]
    fn fails_the_task_when_the_candidates_fail() {
        let analysis = analysis_with(AnalysisScript::Failure(BOOM.to_string()));

        let run = analysis.run_all("src");

        assert_eq!(task_statuses(&run).last(), Some(&"failed"));
        assert_eq!(finished_pipeline(&run)["tasks"][0]["error"], BOOM);
        assert_eq!(finished_pipeline(&run)["status"], "failed");
        assert_eq!(analysis.knowledge("src")["analyzed"], json!({}));
        assert!(analysis.analyzer.facts_jobs().is_empty());
    }

    #[test]
    fn cancels_the_task_when_the_analyzer_is_cancelled() {
        let analysis = analysis_with(AnalysisScript::Cancelled);

        let run = analysis.run_all("src");

        assert_eq!(task_statuses(&run).last(), Some(&"cancelled"));
        let finished = finished_pipeline(&run);
        assert_eq!(finished["done"], 0);
        assert_eq!(finished["failed"], 0);
        assert_eq!(analysis.knowledge("src")["analyzed"], json!({}));
    }

    #[test]
    fn logs_what_the_run_saved() {
        let analysis = persona_analysis();
        let run = analysis.run("src", &[&analysis.ids(&[0])]);
        let pipeline_id = finished_pipeline(&run)["id"].clone();

        let logs = analysis
            .host
            .invoke("pipeline_log_list", json!({ "pipelineId": pipeline_id }))
            .unwrap();

        let texts: Vec<&str> = logs
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["text"].as_str().unwrap())
            .collect();
        assert!(
            texts
                .iter()
                .any(|text| text.starts_with("finding candidates"))
        );
        assert!(
            texts
                .iter()
                .any(|text| text.starts_with("saved 2 entities and 2 facts"))
        );
    }

    #[test]
    fn rejects_a_batch_without_chapters() {
        let analysis = persona_analysis();
        let request = json!({
            "kind": "analysis",
            "novelId": analysis.novel_id,
            "lang": "src",
            "tasks": [{ "chapterId": analysis.chapter_ids[0], "subtasks": [] }],
        });

        assert_eq!(analysis.rejection_of(request), "invalid_input");
    }

    #[test]
    fn rejects_a_batch_of_more_than_ten_chapters() {
        let analysis = persona_analysis();
        let ids: Vec<String> = (0..11).map(|index| format!("chapter-{index}")).collect();
        let borrowed: Vec<&str> = ids.iter().map(String::as_str).collect();

        let request = analysis_request(analysis.novel_id, "src", &[&borrowed]);

        assert_eq!(analysis.rejection_of(request), "invalid_input");
    }

    #[test]
    fn rejects_a_chapter_in_two_batches() {
        let analysis = persona_analysis();

        let request = analysis_request(
            analysis.novel_id,
            "src",
            &[&analysis.ids(&[0, 1]), &analysis.ids(&[1, 2])],
        );

        assert_eq!(analysis.rejection_of(request), "invalid_input");
    }

    #[test]
    fn rejects_a_passage_task() {
        let analysis = persona_analysis();
        let request = json!({
            "kind": "analysis",
            "novelId": analysis.novel_id,
            "lang": "src",
            "tasks": [{
                "chapterId": analysis.chapter_ids[0],
                "passage": 1,
                "subtasks": [{ "id": analysis.chapter_ids[0] }],
            }],
        });

        assert_eq!(analysis.rejection_of(request), "invalid_input");
    }

    #[test]
    fn rejects_an_unsupported_language() {
        let analysis = persona_analysis();

        for lang in ["FR", "vi", "ZH", ""] {
            let request = analysis_request(analysis.novel_id, lang, &[&analysis.ids(&[0])]);

            assert_eq!(analysis.rejection_of(request), "invalid_input");
        }
    }

    #[test]
    fn rejects_a_request_without_a_language() {
        let analysis = persona_analysis();
        let mut request = analysis_request(analysis.novel_id, "src", &[&analysis.ids(&[0])]);
        request.as_object_mut().unwrap().remove("lang");

        assert_eq!(analysis.rejection_of(request), "invalid_input");
    }

    #[test]
    fn takes_the_language_from_params_when_missing() {
        let analysis = persona_analysis();
        let mut request = analysis_request(analysis.novel_id, "src", &[&analysis.ids(&[0])]);
        request.as_object_mut().unwrap().remove("lang");
        request["params"] = json!({ "lang": "src" });

        let run = analysis.host.run_pipeline(request);

        assert_eq!(finished_pipeline(&run)["target"], "src");
    }

    #[test]
    fn rejects_a_language_without_translated_text() {
        let analysis = persona_analysis();

        for lang in ["VI", "EN"] {
            let request = analysis_request(analysis.novel_id, lang, &[&analysis.ids(&[0])]);

            assert_eq!(analysis.rejection_of(request), "invalid_input");
        }
    }

    #[test]
    fn rejects_an_unknown_chapter() {
        let analysis = persona_analysis();

        let request = analysis_request(analysis.novel_id, "src", &[&["missing"]]);

        assert_eq!(analysis.rejection_of(request), "not_found");
    }

    #[test]
    fn rejects_an_unknown_novel() {
        let analysis = persona_analysis();

        let request = analysis_request(MISSING_ID, "src", &[&analysis.ids(&[0])]);

        assert_eq!(analysis.rejection_of(request), "not_found");
    }

    #[test]
    fn rejects_a_request_without_batches() {
        let analysis = persona_analysis();

        assert_eq!(
            analysis.rejection_of(analysis_request(analysis.novel_id, "src", &[])),
            "invalid_input"
        );
    }
}
