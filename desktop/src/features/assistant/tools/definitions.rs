use crate::features::assistant::tools::novel::OUTLINE_PAGE;
use crate::features::assistant::tools::paging::NEXT_NOTE;
use serde_json::Value;
use serde_json::json;

fn novel_id_property() -> Value {
    json!({ "type": "integer", "description": "Novel id from read_novel." })
}

fn target_property() -> Value {
    json!({ "type": "string", "enum": ["VI", "EN"], "description": "Translation target language." })
}

fn lang_property() -> Value {
    json!({ "type": "string", "enum": ["src", "VI", "EN"], "description": "Knowledge language: src is the original text, VI and EN are translations." })
}

fn from_property() -> Value {
    json!({ "type": "integer", "minimum": 1, "description": "First paragraph position, default 1." })
}

fn to_property() -> Value {
    json!({ "type": "integer", "minimum": 1, "description": "Last paragraph position, default the end of the chapter." })
}

fn chapter_property() -> Value {
    json!({ "type": "integer", "description": "Chapter number from read_novel." })
}

pub(super) fn novel_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "read_novel",
            "description": format!("Without `novelId`, list every novel (id, title, author, language, tags, chapter count, and per language the number of translated and analyzed chapters). With `novelId`, read one novel: its metadata, per target language the translated chapters and per language the analyzed chapters as number ranges (e.g. \"1-49,52\"), and a page of at most {OUTLINE_PAGE} chapters of the outline (number, title, word count). While `next` is not null, call again with `from` set to `next`."),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": { "type": "integer", "description": "Novel id; leave out to list the novels." },
                    "from": { "type": "integer", "minimum": 1, "description": "First chapter number of the outline page, default the first chapter." },
                    "to": { "type": "integer", "minimum": 1, "description": "Last chapter number of the outline page, default the last chapter." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "read_novel_chapter",
            "description": format!("Read the paragraphs of one chapter; positions are 1-based. {NEXT_NOTE}"),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": novel_id_property(),
                    "chapter": chapter_property(),
                    "from": from_property(),
                    "to": to_property()
                },
                "required": ["novelId", "chapter"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "read_novel_knowledge",
            "description": "Read the knowledge base of one novel: its entities (id, type, name, titles, aliases, chapters where they appear), the facts that touch them, and the `types` and `predicates` the ontology allows. Filter entities by `type` and by `query` (name, titles or aliases). While `next` is not null, call again with `offset` set to `next`.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": novel_id_property(),
                    "lang": lang_property(),
                    "query": { "type": "string", "description": "Keep only entities whose name, titles or aliases contain this text." },
                    "type": { "type": "string", "description": "Keep only entities of this type key." },
                    "offset": { "type": "integer", "minimum": 0, "description": "Entities to skip, default 0." },
                    "limit": { "type": "integer", "minimum": 1, "description": "Entities per page, default 80, at most 400." }
                },
                "required": ["novelId", "lang"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "read_translation",
            "description": format!("Read the translation of one novel. `part` text (default) returns the paragraphs of one `chapter` next to their source and fails when the chapter has no translation yet. {NEXT_NOTE} `part` guide returns the translation guidelines, the dictionary entries (id, src, dst, type, note) and the consistency warnings."),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": novel_id_property(),
                    "target": target_property(),
                    "part": { "type": "string", "enum": ["text", "guide"], "description": "What to read, default text." },
                    "chapter": chapter_property(),
                    "from": from_property(),
                    "to": to_property()
                },
                "required": ["novelId", "target"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "read_knowledge_issues",
            "description": "Read the issues the knowledge checker finds in the knowledge base of one novel, the same ones the user sees in the Knowledge review tab: id, rule, severity, message and the items involved (entities and facts, each with its evidence). Filter by `issueIds` and `rule`. At most 50 issues are returned.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": novel_id_property(),
                    "lang": lang_property(),
                    "issueIds": { "type": "array", "items": { "type": "string" }, "description": "Keep only the issues with these ids." },
                    "rule": { "type": "string", "description": "Keep only the issues raised by this rule key." }
                },
                "required": ["novelId", "lang"],
                "additionalProperties": false
            }
        }),
    ]
}
