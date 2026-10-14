use crate::testing::assistant::CallKind;
use crate::testing::assistant::Reply;
use crate::testing::assistant::action_of;
use crate::testing::assistant::assistant_host;
use crate::testing::assistant::lookbook_proposal;
use crate::testing::assistant::lookbook_proposal_with;
use crate::testing::assistant::manage_assistant;
use crate::testing::assistant::messages_of;
use crate::testing::assistant::new_session;
use crate::testing::assistant::run_assistant_reject;
use crate::testing::assistant::run_assistant_send;
use crate::testing::assistant::scripting_proposal;
use crate::testing::assistant::send_ok;
use crate::testing::assistant::spawn_assistant_send;
use crate::testing::assistant::workspace_scope;
use crate::testing::host::CommandHost;
use crate::testing::lookbook::get_book;
use crate::testing::lookbook::lookbook_project;
use crate::testing::novels::code_of;
use crate::testing::novels::import_mockup;
use crate::testing::novels::novel_id_of;
use crate::testing::projects::create_project_for;
use crate::testing::projects::project_id_of;
use crate::testing::projects::tick;
use crate::testing::scripting::block_json;
use crate::testing::scripting::block_of;
use crate::testing::scripting::create_script;
use crate::testing::scripting::film_script;
use crate::testing::scripting::free_unit;
use crate::testing::scripting::read_unit_file;
use crate::testing::scripting::scripted_project;
use crate::testing::scripting::scripting_of;
use serde_json::Value;
use serde_json::json;
use std::path::Path;

const TITLE_LIMIT: usize = 48;
const PREVIEW_LIMIT: usize = 120;
const HISTORY_CHARS: usize = 600;

fn accept(host: &CommandHost, session_id: &str, action_id: &str) -> Result<Value, Value> {
    host.invoke(
        "assistant_action_accept",
        json!({ "sessionId": session_id, "actionId": action_id }),
    )
}

fn delete(host: &CommandHost, id: &str) -> Result<Value, Value> {
    host.invoke("assistant_session_delete", json!({ "id": id }))
}

fn fetch(host: &CommandHost, id: &str) -> Result<Value, Value> {
    host.invoke("assistant_session_get", json!({ "id": id }))
}

fn listed(host: &CommandHost) -> Vec<Value> {
    host.invoke("assistant_session_list", json!({}))
        .unwrap()
        .as_array()
        .unwrap()
        .clone()
}

fn project_scope(project_id: i64) -> Value {
    json!({ "kind": "project", "projectId": project_id })
}

fn scripted_unit_project(host: &CommandHost) -> i64 {
    let project_id = scripted_project(host);
    let unit = free_unit(
        "u1",
        "Opening",
        json!([block_json("B1", "narration", "old", "")]),
        "",
    );
    let mut script = film_script(vec![unit]);
    script["seq"] = json!(1);
    create_script(host, project_id, script);
    project_id
}

fn scripting_reply(project_id: i64, text: &str) -> Reply {
    let incoming = vec![
        block_of("B1", "narration", "edited", ""),
        block_of("", "action", "new", ""),
    ];
    Reply::text(text).proposal(scripting_proposal(project_id, "u1", "Rewrite", incoming))
}

fn proposed_session(host: &CommandHost, project_id: i64) -> (String, Value) {
    let id = new_session(host, project_scope(project_id));
    let session = send_ok(host, &id, "please rewrite");
    (id, session)
}

fn stored_blocks(folder: &Path, project_id: i64) -> Value {
    read_unit_file(folder, project_id, "u1").unwrap()["blocks"].clone()
}

mod assistant_session {
    use super::*;

    #[test]
    fn creates_a_workspace_session_without_messages() {
        let (host, _, _) = assistant_host();

        let created = host
            .invoke(
                "assistant_session_create",
                json!({ "scope": workspace_scope() }),
            )
            .unwrap();

        assert_eq!(created["title"], "");
        assert_eq!(created["messageCount"], 0);
        assert_eq!(created["scope"]["kind"], "workspace");
        assert!(created["messages"].as_array().unwrap().is_empty());
    }

    #[test]
    fn drops_stray_ids_from_a_workspace_scope() {
        let (host, _, _) = assistant_host();
        let scope = json!({ "kind": "workspace", "novelId": 4, "projectId": 9 });

        let created = host
            .invoke("assistant_session_create", json!({ "scope": scope }))
            .unwrap();

        assert_eq!(created["scope"]["novelId"], Value::Null);
        assert_eq!(created["scope"]["projectId"], Value::Null);
    }

    #[test]
    fn rejects_a_novel_scope_without_a_novel_id() {
        let (host, _, _) = assistant_host();

        let result = host.invoke(
            "assistant_session_create",
            json!({ "scope": { "kind": "novel" } }),
        );

        assert_eq!(code_of(result), "invalid");
    }

    #[test]
    fn rejects_a_novel_scope_for_an_unknown_novel() {
        let (host, _, _) = assistant_host();

        let result = host.invoke(
            "assistant_session_create",
            json!({ "scope": { "kind": "novel", "novelId": 77 } }),
        );

        assert_eq!(code_of(result), "invalid");
    }

    #[test]
    fn accepts_a_known_novel_and_drops_the_project_id() {
        let (host, _, _) = assistant_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let scope = json!({ "kind": "novel", "novelId": novel_id, "projectId": 5 });

        let created = host
            .invoke("assistant_session_create", json!({ "scope": scope }))
            .unwrap();

        assert_eq!(created["scope"]["novelId"], novel_id);
        assert_eq!(created["scope"]["projectId"], Value::Null);
    }

    #[test]
    fn rejects_a_project_scope_without_a_project_id() {
        let (host, _, _) = assistant_host();

        let result = host.invoke(
            "assistant_session_create",
            json!({ "scope": { "kind": "project" } }),
        );

        assert_eq!(code_of(result), "invalid");
    }

    #[test]
    fn rejects_a_project_scope_for_an_unknown_project() {
        let (host, _, _) = assistant_host();

        let result = host.invoke(
            "assistant_session_create",
            json!({ "scope": project_scope(404) }),
        );

        assert_eq!(code_of(result), "invalid");
    }

    #[test]
    fn accepts_a_known_project_and_drops_the_novel_id() {
        let (host, _, _) = assistant_host();
        let project_id = scripted_project(&host);
        let scope = json!({ "kind": "project", "projectId": project_id, "novelId": 3 });

        let created = host
            .invoke("assistant_session_create", json!({ "scope": scope }))
            .unwrap();

        assert_eq!(created["scope"]["projectId"], project_id);
        assert_eq!(created["scope"]["novelId"], Value::Null);
    }

    #[test]
    fn reads_back_a_created_session_by_id() {
        let (host, _, _) = assistant_host();
        let id = new_session(&host, workspace_scope());

        let session = fetch(&host, &id).unwrap();

        assert_eq!(session["id"], id.as_str());
    }

    #[test]
    fn reports_an_unknown_session_as_not_found() {
        let (host, _, _) = assistant_host();

        let result = fetch(&host, "missing");

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn hides_sessions_that_have_no_messages() {
        let (host, _, _) = assistant_host();
        new_session(&host, workspace_scope());

        assert!(listed(&host).is_empty());
    }

    #[test]
    fn lists_the_most_recently_updated_session_first() {
        let (host, _, _) = assistant_host();
        let older = new_session(&host, workspace_scope());
        let newer = new_session(&host, workspace_scope());
        send_ok(&host, &older, "first question");
        tick();
        send_ok(&host, &newer, "second question");
        tick();

        let ids: Vec<Value> = listed(&host).iter().map(|row| row["id"].clone()).collect();

        assert_eq!(ids, vec![json!(newer), json!(older)]);
        send_ok(&host, &older, "follow up");
        assert_eq!(listed(&host)[0]["id"], older.as_str());
    }

    #[test]
    fn reports_no_workspace_before_one_is_open() {
        let host = CommandHost::new(Vec::new());
        host.manage_novel_services();
        let agent = crate::testing::assistant::ScriptedAssistantAgent::new();
        manage_assistant(&host, &agent);

        let result = host.invoke("assistant_session_list", json!({}));

        assert_eq!(code_of(result), "no_workspace");
    }

    #[test]
    fn reports_no_quota_when_the_agent_has_none() {
        let (host, _, _) = assistant_host();

        let quota = host.invoke("assistant_quota_get", json!({})).unwrap();

        assert_eq!(quota, Value::Null);
    }
}

mod assistant_send {
    use super::*;

    #[test]
    fn rejects_an_empty_message() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());

        let run = run_assistant_send(&host, &id, "  \n ");

        assert_eq!(code_of(run.result), "invalid");
        assert!(agent.calls().is_empty());
    }

    #[test]
    fn reports_an_unknown_session_as_not_found() {
        let (host, agent, _) = assistant_host();

        let run = run_assistant_send(&host, "missing", "hello");

        assert_eq!(code_of(run.result), "not_found");
        assert!(agent.calls().is_empty());
    }

    #[test]
    fn stores_the_question_and_the_answer() {
        let (host, agent, _) = assistant_host();
        agent.push(Reply::text("Hi there!"));
        let id = new_session(&host, workspace_scope());

        let session = send_ok(&host, &id, "  Hello world  ");

        let messages = messages_of(&session);
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[0]["role"], "user");
        assert_eq!(messages[0]["text"], "Hello world");
        assert_eq!(messages[1]["role"], "assistant");
        assert_eq!(messages[1]["text"], "Hi there!");
        assert_eq!(session["messageCount"], 2);
        assert_eq!(session["title"], "Hello world");
        assert_eq!(session["preview"], "Hi there!");
        assert_eq!(fetch(&host, &id).unwrap()["messageCount"], 2);
    }

    #[test]
    fn clips_a_long_title_to_the_title_limit() {
        let (host, _, _) = assistant_host();
        let id = new_session(&host, workspace_scope());

        let session = send_ok(&host, &id, &"a".repeat(TITLE_LIMIT + 12));

        let title = session["title"].as_str().unwrap();
        assert_eq!(title.chars().count(), TITLE_LIMIT);
        assert!(title.ends_with('…'));
    }

    #[test]
    fn titles_the_session_by_the_first_non_empty_line() {
        let (host, _, _) = assistant_host();
        let id = new_session(&host, workspace_scope());

        let session = send_ok(&host, &id, "\n\n  Opening line  \nsecond line");

        assert_eq!(session["title"], "Opening line");
    }

    #[test]
    fn keeps_the_title_after_later_questions() {
        let (host, _, _) = assistant_host();
        let id = new_session(&host, workspace_scope());
        send_ok(&host, &id, "first question");

        let session = send_ok(&host, &id, "second question");

        assert_eq!(session["title"], "first question");
        assert_eq!(session["messageCount"], 4);
    }

    #[test]
    fn clips_a_long_answer_for_the_preview() {
        let (host, agent, _) = assistant_host();
        agent.push(Reply::text(&"b".repeat(PREVIEW_LIMIT + 30)));
        let id = new_session(&host, workspace_scope());

        let session = send_ok(&host, &id, "question");

        assert_eq!(
            session["preview"].as_str().unwrap().chars().count(),
            PREVIEW_LIMIT
        );
        assert_eq!(last_text(&session).chars().count(), PREVIEW_LIMIT + 30);
    }

    #[test]
    fn opens_the_cli_session_with_the_scope_and_question() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());

        send_ok(&host, &id, "What happens next?");

        let calls = agent.calls();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].kind, CallKind::Start);
        assert!(calls[0].prompt.contains("What happens next?"));
        assert!(calls[0].prompt.contains("\"kind\":\"workspace\""));
    }

    #[test]
    fn resumes_the_stored_cli_session_on_the_next_turn() {
        let (host, agent, _) = assistant_host();
        agent.push(Reply::text("one").session("cli-abc"));
        let id = new_session(&host, workspace_scope());
        send_ok(&host, &id, "first question");

        send_ok(&host, &id, "second question");

        let calls = agent.calls();
        assert_eq!(calls[1].kind, CallKind::Resume);
        assert_eq!(calls[1].session.as_deref(), Some("cli-abc"));
        assert!(calls[1].prompt.contains("second question"));
        assert!(!calls[1].prompt.contains("\"kind\":\"workspace\""));
    }

    #[test]
    fn starts_again_with_history_after_a_provider_switch() {
        let (host, agent, _) = assistant_host();
        agent.push(Reply::text("first answer"));
        let id = new_session(&host, workspace_scope());
        send_ok(&host, &id, "first question");
        agent.set_provider("codex");

        send_ok(&host, &id, "second question");

        let second = &agent.calls()[1];
        assert_eq!(second.kind, CallKind::Start);
        assert!(second.prompt.contains("first question"));
        assert!(second.prompt.contains("first answer"));
        assert!(second.prompt.contains("second question"));
    }

    #[test]
    fn puts_only_the_last_ten_messages_in_the_history() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());
        for number in 1..=6 {
            agent.set_provider(&format!("provider-{number}"));
            agent.push(Reply::text(&format!("answer-{number}")));
            send_ok(&host, &id, &format!("ask-{number}"));
        }
        agent.set_provider("provider-7");

        send_ok(&host, &id, "ask-7");

        let prompt = &agent.calls()[6].prompt;
        assert!(!prompt.contains("ask-1"));
        assert!(!prompt.contains("answer-1"));
        assert!(prompt.contains("ask-2"));
        assert!(prompt.contains("answer-6"));
    }

    #[test]
    fn truncates_long_history_messages() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());
        send_ok(&host, &id, &"x".repeat(HISTORY_CHARS + 100));
        agent.set_provider("codex");

        send_ok(&host, &id, "next");

        let prompt = &agent.calls()[1].prompt;
        assert!(prompt.contains(&"x".repeat(HISTORY_CHARS - 50)));
        assert!(!prompt.contains(&"x".repeat(HISTORY_CHARS + 1)));
    }

    #[test]
    fn describes_the_linked_novel_for_a_project_scope() {
        let (host, agent, _) = assistant_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let project_id = project_id_of(&create_project_for(&host, "Linked", novel_id));
        let id = new_session(&host, project_scope(project_id));

        send_ok(&host, &id, "about this project");

        let prompt = &agent.calls()[0].prompt;
        assert!(prompt.contains(&format!("\"linkedNovelId\":{novel_id}")));
        assert!(prompt.contains("\"textLang\":\"src\""));
        assert!(prompt.contains(&format!("\"projectId\":{project_id}")));
    }

    #[test]
    fn removes_the_question_when_the_agent_fails() {
        let (host, agent, _) = assistant_host();
        agent.fail_next("agent crashed");
        let id = new_session(&host, workspace_scope());

        let run = run_assistant_send(&host, &id, "question");

        let error = run.result.unwrap_err();
        assert_eq!(error["code"], "agent");
        assert_eq!(error["detail"], "agent crashed");
        let session = fetch(&host, &id).unwrap();
        assert!(messages_of(&session).is_empty());
        assert_eq!(session["messageCount"], 0);
        assert!(listed(&host).is_empty());
    }

    #[test]
    fn fails_before_the_agent_when_no_provider_is_set() {
        let (host, agent, _) = assistant_host();
        agent.fail_provider("no agent installed");
        let id = new_session(&host, workspace_scope());

        let run = run_assistant_send(&host, &id, "question");

        let error = run.result.unwrap_err();
        assert_eq!(error["code"], "agent");
        assert_eq!(error["detail"], "no agent installed");
        assert!(agent.calls().is_empty());
        assert!(messages_of(&fetch(&host, &id).unwrap()).is_empty());
    }

    #[test]
    fn grants_a_token_for_the_turn_and_revokes_it_after() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());

        send_ok(&host, &id, "question");

        let call = &agent.calls()[0];
        assert!(call.token_valid);
        assert!(agent.grants().get(&call.token).is_none());
    }

    #[test]
    fn revokes_the_token_when_the_agent_fails() {
        let (host, agent, _) = assistant_host();
        agent.fail_next("boom");
        let id = new_session(&host, workspace_scope());

        let run = run_assistant_send(&host, &id, "question");

        assert!(run.result.is_err());
        let call = &agent.calls()[0];
        assert!(call.token_valid);
        assert!(agent.grants().get(&call.token).is_none());
    }

    #[test]
    fn rejects_a_second_send_while_the_first_is_running() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());
        let pause = agent.pause();
        let first = spawn_assistant_send(&host, &id, "first");
        pause.wait_until_entered();

        let second = run_assistant_send(&host, &id, "second");

        assert_eq!(code_of(second.result), "busy");
        pause.release();
        assert!(first.join().unwrap().result.is_ok());
        assert_eq!(agent.calls().len(), 1);
    }

    #[test]
    fn accepts_a_new_send_after_the_first_finished() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());
        let pause = agent.pause();
        let first = spawn_assistant_send(&host, &id, "first");
        pause.wait_until_entered();
        pause.release();
        first.join().unwrap().result.unwrap();

        let again = run_assistant_send(&host, &id, "second");

        assert!(again.result.is_ok());
    }

    #[test]
    fn accepts_a_new_send_after_a_failed_one() {
        let (host, agent, _) = assistant_host();
        agent.fail_next("boom");
        let id = new_session(&host, workspace_scope());
        assert!(run_assistant_send(&host, &id, "first").result.is_err());

        let again = run_assistant_send(&host, &id, "second");

        assert!(again.result.is_ok());
    }

    #[test]
    fn streams_one_activity_event_per_tool_call() {
        let (host, agent, _) = assistant_host();
        agent.push(Reply::text("done").labels(&["read_novel(1)", "search_novel(1)"]));
        let id = new_session(&host, workspace_scope());

        let run = run_assistant_send(&host, &id, "question");

        assert_eq!(
            run.events,
            vec![
                json!({ "kind": "activity", "label": "read_novel(1)" }),
                json!({ "kind": "activity", "label": "search_novel(1)" }),
            ]
        );
        let session = run.result.unwrap();
        assert_eq!(
            last_message(&session)["activities"],
            json!(["read_novel(1)", "search_novel(1)"])
        );
    }

    #[test]
    fn keeps_a_verified_citation_and_strips_the_tags() {
        let (host, agent, _) = assistant_host();
        let novel_id = novel_id_of(&import_mockup(&host));
        let citations = json!([
            { "novelId": novel_id, "chapter": 1, "p": 1, "quote": "第一章" },
            { "novelId": novel_id, "chapter": 1, "p": 1, "quote": "not in the text" },
            { "novelId": novel_id, "chapter": 9, "p": 1, "quote": "第一章" },
        ]);
        agent.push(Reply::text(&format!(
            "Answer\n<citations>{citations}</citations>"
        )));
        let id = new_session(&host, workspace_scope());

        let session = send_ok(&host, &id, "question");

        let message = last_message(&session);
        assert_eq!(message["text"], "Answer");
        let kept = message["citations"].as_array().unwrap();
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0]["quote"], "第一章");
    }

    fn last_message(session: &Value) -> Value {
        crate::testing::assistant::last_assistant_message(session)
    }

    fn last_text(session: &Value) -> String {
        last_message(session)["text"].as_str().unwrap().to_string()
    }
}

mod assistant_proposals {
    use super::*;

    #[test]
    fn stores_a_proposal_as_a_pending_action() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "Here is a rewrite"));
        let id = new_session(&host, project_scope(project_id));

        let session = send_ok(&host, &id, "rewrite it");

        let action = action_of(&session, 0);
        assert_eq!(action["status"], "pending");
        assert_eq!(action["kind"], "scripting");
        assert_eq!(action["unitId"], "u1");
        assert_eq!(action["projectId"], project_id);
        assert_eq!(action["note"], Value::Null);
        assert_eq!(action["diff"]["stats"]["added"], 2);
    }

    #[test]
    fn keeps_only_the_last_proposal_for_the_same_target() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        let blocks = vec![block_of("", "narration", "x", "")];
        agent.push(
            Reply::text("two drafts")
                .proposal(scripting_proposal(
                    project_id,
                    "u1",
                    "first",
                    blocks.clone(),
                ))
                .proposal(scripting_proposal(project_id, "u1", "second", blocks)),
        );
        let id = new_session(&host, project_scope(project_id));

        let session = send_ok(&host, &id, "rewrite it");

        let actions = crate::testing::assistant::last_assistant_message(&session)["actions"]
            .as_array()
            .unwrap()
            .clone();
        assert_eq!(actions.len(), 1);
        assert_eq!(actions[0]["summary"], "second");
    }

    #[test]
    fn keeps_proposals_for_different_targets() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        let blocks = vec![block_of("", "narration", "x", "")];
        agent.push(
            Reply::text("many")
                .proposal(scripting_proposal(
                    project_id,
                    "u1",
                    "unit one",
                    blocks.clone(),
                ))
                .proposal(scripting_proposal(project_id, "u2", "unit two", blocks))
                .proposal(lookbook_proposal(project_id, "u1", "Mira", "same id")),
        );
        let id = new_session(&host, project_scope(project_id));

        let session = send_ok(&host, &id, "rewrite it");

        let actions = crate::testing::assistant::last_assistant_message(&session)["actions"]
            .as_array()
            .unwrap()
            .clone();
        let kinds: Vec<&str> = actions
            .iter()
            .map(|action| action["kind"].as_str().unwrap())
            .collect();
        assert_eq!(kinds, vec!["scripting", "scripting", "lookbook"]);
    }

    #[test]
    fn replays_the_stored_actions_on_read() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let id = new_session(&host, project_scope(project_id));
        let sent = send_ok(&host, &id, "rewrite it");

        let read = fetch(&host, &id).unwrap();

        assert_eq!(action_of(&read, 0), action_of(&sent, 0));
    }
}

mod assistant_accept {
    use super::*;

    #[test]
    fn applies_the_scripting_blocks_to_the_unit() {
        let (host, agent, folder) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();

        let answered = accept(&host, &id, &action_id).unwrap();

        assert_eq!(action_of(&answered, 0)["status"], "accepted");
        let blocks = stored_blocks(&folder, project_id);
        assert_eq!(blocks[0]["text"], "edited");
        assert_eq!(blocks[1]["text"], "new");
        assert_eq!(blocks[1]["id"], "B2");
        assert_eq!(
            action_of(&fetch(&host, &id).unwrap(), 0)["status"],
            "accepted"
        );
    }

    #[test]
    fn applies_a_lookbook_proposal_to_the_book() {
        let (host, agent, _) = assistant_host();
        let project_id = lookbook_project(&host);
        let reply = Reply::text("new entry")
            .proposal(lookbook_proposal(project_id, "e-1", "Mira", "Add Mira"));
        agent.push(reply);
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();

        let answered = accept(&host, &id, &action_id).unwrap();

        assert_eq!(action_of(&answered, 0)["status"], "accepted");
        let book = get_book(&host, project_id);
        assert_eq!(book["entries"][0]["id"], "e-1");
        assert_eq!(book["entries"][0]["name"], "Mira");
        assert_eq!(book["entries"][0]["description"], "Mira rides at dawn");
    }

    #[test]
    fn refuses_to_answer_an_action_twice() {
        let (host, agent, folder) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();
        accept(&host, &id, &action_id).unwrap();
        let before = stored_blocks(&folder, project_id);

        let again = accept(&host, &id, &action_id);

        assert_eq!(code_of(again), "invalid");
        assert_eq!(stored_blocks(&folder, project_id), before);
    }

    #[test]
    fn reports_an_unknown_action_as_not_found() {
        let (host, _, _) = assistant_host();
        let id = new_session(&host, workspace_scope());

        let result = accept(&host, &id, "missing");

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn reports_an_unknown_session_as_not_found() {
        let (host, _, _) = assistant_host();

        let result = accept(&host, "missing", "missing");

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn refuses_a_scripting_proposal_without_blocks() {
        let (host, agent, folder) = assistant_host();
        let project_id = scripted_unit_project(&host);
        let before = stored_blocks(&folder, project_id);
        let empty = Reply::text("empty").proposal(scripting_proposal(
            project_id,
            "u1",
            "nothing",
            Vec::new(),
        ));
        agent.push(empty);
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();

        let result = accept(&host, &id, &action_id);

        assert_eq!(code_of(result), "invalid");
        assert_eq!(stored_blocks(&folder, project_id), before);
        assert_eq!(
            action_of(&fetch(&host, &id).unwrap(), 0)["status"],
            "pending"
        );
    }

    #[test]
    fn keeps_the_action_pending_when_the_unit_is_gone() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        let blocks = vec![block_of("", "narration", "x", "")];
        let missing = Reply::text("ghost").proposal(scripting_proposal(
            project_id,
            "ghost",
            "missing unit",
            blocks,
        ));
        agent.push(missing);
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();

        let result = accept(&host, &id, &action_id);

        assert_eq!(code_of(result), "storage");
        assert_eq!(
            action_of(&fetch(&host, &id).unwrap(), 0)["status"],
            "pending"
        );
    }

    #[test]
    fn keeps_the_action_pending_when_the_entry_is_unknown() {
        let (host, agent, _) = assistant_host();
        let project_id = lookbook_project(&host);
        let update = crate::features::preproduction::lookbook::diff::LookbookIncoming {
            description: Some("changed".to_string()),
            ..Default::default()
        };
        let reply = Reply::text("update").proposal(lookbook_proposal_with(
            project_id, "ghost", "Ghost", "Edit", update,
        ));
        agent.push(reply);
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();

        let result = accept(&host, &id, &action_id);

        assert_eq!(code_of(result), "storage");
        assert_eq!(
            action_of(&fetch(&host, &id).unwrap(), 0)["status"],
            "pending"
        );
        assert_eq!(get_book(&host, project_id), Value::Null);
    }

    #[test]
    fn overwrites_edits_made_after_the_proposal() {
        let (host, agent, folder) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();
        scripting_of(&host)
            .unit_apply(
                project_id,
                "u1",
                vec![block_of("B1", "narration", "manual edit", "")],
            )
            .unwrap();
        assert_eq!(stored_blocks(&folder, project_id)[0]["text"], "manual edit");

        accept(&host, &id, &action_id).unwrap();

        let blocks = stored_blocks(&folder, project_id);
        assert_eq!(blocks[0]["text"], "edited");
        assert_eq!(blocks.as_array().unwrap().len(), 2);
    }
}

mod assistant_reject {
    use super::*;

    #[test]
    fn rejects_without_a_note_and_without_the_agent() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();
        let calls = agent.calls().len();

        let run = run_assistant_reject(&host, &id, &action_id, "");

        let answered = run.result.unwrap();
        assert_eq!(action_of(&answered, 0)["status"], "rejected");
        assert_eq!(action_of(&answered, 0)["note"], Value::Null);
        assert_eq!(agent.calls().len(), calls);
        assert_eq!(messages_of(&answered).len(), 2);
        assert!(run.events.is_empty());
    }

    #[test]
    fn treats_a_blank_note_as_no_note() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();
        let calls = agent.calls().len();

        let answered = run_assistant_reject(&host, &id, &action_id, "   ")
            .result
            .unwrap();

        assert_eq!(action_of(&answered, 0)["status"], "rejected");
        assert_eq!(agent.calls().len(), calls);
    }

    #[test]
    fn leaves_the_script_untouched_when_rejected() {
        let (host, agent, folder) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();
        let before = stored_blocks(&folder, project_id);

        run_assistant_reject(&host, &id, &action_id, "")
            .result
            .unwrap();

        assert_eq!(stored_blocks(&folder, project_id), before);
    }

    #[test]
    fn answers_the_agent_with_a_hidden_message_for_a_note() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();
        agent.push(Reply::text("Revised.").labels(&["diff_project_scripting"]));

        let run = run_assistant_reject(&host, &id, &action_id, "  too long  ");

        let answered = run.result.unwrap();
        let messages = messages_of(&answered);
        let rejected = messages[1]["actions"][0].clone();
        assert_eq!(rejected["status"], "rejected");
        assert_eq!(rejected["note"], "too long");
        assert_eq!(messages.len(), 4);
        let hidden = &messages[2];
        assert_eq!(hidden["role"], "user");
        assert_eq!(hidden["actionId"], action_id.as_str());
        assert_eq!(
            hidden["text"],
            "<action-answer unit=\"u1\" decision=\"reject\">too long</action-answer>"
        );
        assert_eq!(messages[3]["text"], "Revised.");
        assert_eq!(answered["messageCount"], 3);
        assert_eq!(answered["title"], "please rewrite");
        assert_eq!(
            run.events,
            vec![json!({ "kind": "activity", "label": "diff_project_scripting" })]
        );
        let last = agent.calls().last().cloned().unwrap();
        assert_eq!(last.kind, CallKind::Resume);
        assert!(last.prompt.contains("action-answer"));
    }

    #[test]
    fn names_the_entry_for_a_rejected_lookbook_edit() {
        let (host, agent, _) = assistant_host();
        let project_id = lookbook_project(&host);
        let reply = Reply::text("new entry")
            .proposal(lookbook_proposal(project_id, "e-1", "Mira", "Add Mira"));
        agent.push(reply);
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();

        let answered = run_assistant_reject(&host, &id, &action_id, "not her")
            .result
            .unwrap();

        assert_eq!(
            messages_of(&answered)[2]["text"],
            "<action-answer entry=\"e-1\" decision=\"reject\">not her</action-answer>"
        );
    }

    #[test]
    fn keeps_the_rejection_when_the_agent_fails() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();
        agent.fail_next("agent crashed");

        let run = run_assistant_reject(&host, &id, &action_id, "too long");

        assert_eq!(code_of(run.result), "agent");
        let stored = fetch(&host, &id).unwrap();
        let rejected = action_of(&stored, 0);
        assert_eq!(rejected["status"], "rejected");
        assert_eq!(rejected["note"], "too long");
        assert_eq!(messages_of(&stored).len(), 2);
        assert_eq!(stored["messageCount"], 2);
    }

    #[test]
    fn refuses_to_reject_an_accepted_action() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();
        accept(&host, &id, &action_id).unwrap();

        let run = run_assistant_reject(&host, &id, &action_id, "");

        assert_eq!(code_of(run.result), "invalid");
        assert_eq!(
            action_of(&fetch(&host, &id).unwrap(), 0)["status"],
            "accepted"
        );
    }

    #[test]
    fn rejects_a_note_while_the_session_is_answering() {
        let (host, agent, _) = assistant_host();
        let project_id = scripted_unit_project(&host);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();
        let pause = agent.pause();
        let running = spawn_assistant_send(&host, &id, "another question");
        pause.wait_until_entered();

        let run = run_assistant_reject(&host, &id, &action_id, "too long");

        assert_eq!(code_of(run.result), "busy");
        pause.release();
        running.join().unwrap().result.unwrap();
        let stored = fetch(&host, &id).unwrap();
        assert_eq!(messages_of(&stored)[1]["actions"][0]["status"], "pending");
    }
}

mod assistant_delete {
    use super::*;

    #[test]
    fn reports_an_unknown_session_as_not_found() {
        let (host, _, _) = assistant_host();

        let result = delete(&host, "missing");

        assert_eq!(code_of(result), "not_found");
    }

    #[test]
    fn removes_the_session_with_its_messages() {
        let (host, _, _) = assistant_host();
        let id = new_session(&host, workspace_scope());
        send_ok(&host, &id, "question");

        delete(&host, &id).unwrap();

        assert_eq!(code_of(fetch(&host, &id)), "not_found");
        assert!(listed(&host).is_empty());
    }

    #[test]
    fn removes_the_pending_actions_without_applying_them() {
        let (host, agent, folder) = assistant_host();
        let project_id = scripted_unit_project(&host);
        let before = stored_blocks(&folder, project_id);
        agent.push(scripting_reply(project_id, "draft"));
        let (id, session) = proposed_session(&host, project_id);
        let action_id = action_of(&session, 0)["id"].as_str().unwrap().to_string();

        delete(&host, &id).unwrap();

        assert_eq!(code_of(accept(&host, &id, &action_id)), "not_found");
        assert_eq!(stored_blocks(&folder, project_id), before);
    }

    #[test]
    fn forgets_the_cli_session_of_the_same_provider() {
        let (host, agent, _) = assistant_host();
        agent.push(Reply::text("one").session("cli-keep"));
        let id = new_session(&host, workspace_scope());
        send_ok(&host, &id, "question");

        delete(&host, &id).unwrap();

        assert_eq!(agent.forgotten(), vec!["cli-keep".to_string()]);
    }

    #[test]
    fn keeps_the_cli_session_of_another_provider() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());
        send_ok(&host, &id, "question");
        agent.set_provider("codex");

        delete(&host, &id).unwrap();

        assert!(agent.forgotten().is_empty());
    }

    #[test]
    fn forgets_nothing_for_a_session_never_answered() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());

        delete(&host, &id).unwrap();

        assert!(agent.forgotten().is_empty());
    }

    #[test]
    fn refuses_to_delete_a_session_that_is_answering() {
        let (host, agent, _) = assistant_host();
        let id = new_session(&host, workspace_scope());
        let pause = agent.pause();
        let running = spawn_assistant_send(&host, &id, "question");
        pause.wait_until_entered();

        let result = delete(&host, &id);

        assert_eq!(code_of(result), "busy");
        pause.release();
        running.join().unwrap().result.unwrap();
        assert!(fetch(&host, &id).is_ok());
    }
}
