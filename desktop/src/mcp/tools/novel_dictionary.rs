use crate::features::novel::models::NovelSummary;
use crate::features::novel::translation::diff::DictionaryIssue;
use crate::features::novel::translation::diff::DictionaryProposal;
use crate::features::novel::translation::diff::dictionary_diff;
use crate::features::novel::translation::diff::dictionary_issues;
use crate::features::novel::translation::discovery::scan::Candidate;
use crate::features::novel::translation::models::DictChanges;
use crate::features::novel::translation::models::DictEntry;
use crate::features::novel::translation::models::DictInput;
use crate::features::novel::translation::models::TranslationTarget;
use crate::features::novel::translation::service::DICT_TYPES;
use crate::features::novel::translation::service::NovelDictionary;
use crate::mcp::contract::ActionProposal;
use crate::mcp::contract::ToolEffect;
use crate::mcp::sources::Sources;
use crate::mcp::tools::ToolContext;
use crate::mcp::tools::ToolOutput;
use crate::mcp::tools::helpers::args::optional_str;
use crate::mcp::tools::helpers::args::output;
use crate::mcp::tools::helpers::args::required_int;
use crate::mcp::tools::helpers::args::required_str;
use crate::mcp::tools::helpers::paging::next_offset;
use crate::mcp::tools::helpers::paging::offset_limit;
use crate::mcp::tools::helpers::scope::find_novel;
use serde::de::DeserializeOwned;
use serde_json::Value;
use serde_json::json;

const MAX_SCANNED_TERMS: usize = 500;
const PAGE_ENTRIES: usize = 200;
const PAGE_TERMS: usize = 100;
const NO_CHANGE: &str = "the proposal changes no entry";

struct DictionaryScope {
    novel: NovelSummary,
    target: TranslationTarget,
}

pub(super) fn read_novel_dictionary(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let scope = scope_of(args, ctx, sources)?;
    let query = optional_str(args, "query")?.unwrap_or_default();
    let (offset, limit) = offset_limit(args, PAGE_ENTRIES, PAGE_ENTRIES)?;
    let dictionary = sources
        .translation
        .dictionary(scope.novel.id, scope.target)?;
    let needle = query.trim().to_lowercase();
    let matching: Vec<&DictEntry> = dictionary
        .entries
        .iter()
        .filter(|entry| matches(entry, &needle))
        .collect();
    let page: Vec<&&DictEntry> = matching.iter().skip(offset).take(limit).collect();
    let label = format!(
        "{} → {}/{} mục",
        call_prefix("read_novel_dictionary", &scope),
        page.len(),
        matching.len()
    );
    let value = json!({
        "novelId": scope.novel.id,
        "novelLang": scope.novel.lang,
        "lang": scope.target.as_str(),
        "guidelines": dictionary.guidelines,
        "types": DICT_TYPES,
        "excluded": dictionary.excluded.len(),
        "total": matching.len(),
        "entries": page.iter().map(|entry| entry_json(entry)).collect::<Vec<_>>(),
        "next": next_offset(offset + page.len(), matching.len()),
    });
    Ok(output(value, label))
}

pub(super) fn scan_novel_terms(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let scope = scope_of(args, ctx, sources)?;
    let (offset, limit) = offset_limit(args, PAGE_TERMS, PAGE_TERMS)?;
    let terms = sources
        .translation
        .scan_terms(scope.novel.id, MAX_SCANNED_TERMS)?;
    let page: Vec<String> = terms
        .iter()
        .skip(offset)
        .take(limit)
        .map(term_line)
        .collect();
    let label = format!(
        "{} → {}/{} ứng viên",
        call_prefix("scan_novel_terms", &scope),
        page.len(),
        terms.len()
    );
    let value = json!({
        "novelId": scope.novel.id,
        "lang": scope.target.as_str(),
        "format": "string|count|chapters|quote",
        "total": terms.len(),
        "terms": page,
        "next": next_offset(offset + page.len(), terms.len()),
    });
    Ok(output(value, label))
}

pub(super) fn diff_novel_dictionary(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let summary = required_str(args, "summary")?;
    let scope = scope_of(args, ctx, sources)?;
    let prefix = call_prefix("diff_novel_dictionary", &scope);
    let changes = DictChanges {
        entries: list_of::<DictInput>(args, "entries")?
            .into_iter()
            .map(DictInput::trimmed)
            .collect(),
        removed: list_of(args, "remove")?,
    };
    let NovelDictionary {
        entries: current,
        excluded,
        ..
    } = sources
        .translation
        .dictionary(scope.novel.id, scope.target)?;
    let srcs: Vec<String> = changes
        .entries
        .iter()
        .map(|entry| entry.src.clone())
        .collect();
    let counts = sources.translation.occurrences(scope.novel.id, &srcs)?;
    let mut issues = dictionary_issues(&current, &excluded, &changes, &counts);
    if !issues.is_empty() {
        return Ok(rejected(&issues, prefix));
    }
    let diff = dictionary_diff(&current, &changes, &counts);
    if diff.rows.is_empty() {
        issues.push(DictionaryIssue {
            src: String::new(),
            error: NO_CHANGE.to_string(),
        });
        return Ok(rejected(&issues, prefix));
    }
    let stats = &diff.stats;
    let label = format!(
        "{prefix} → +{} -{} ~{}",
        stats.added, stats.removed, stats.changed
    );
    let value = json!({ "ok": true, "errors": [], "stats": stats });
    let mut result = output(value, label);
    result
        .effects
        .push(ToolEffect::Proposal(ActionProposal::Dictionary(
            DictionaryProposal {
                novel_id: scope.novel.id,
                novel_title: scope.novel.display_name().to_string(),
                target_id: format!("{}:{}", scope.novel.id, scope.target.as_str()),
                lang: scope.target.as_str().to_string(),
                summary,
                diff,
                incoming: changes,
            },
        )));
    Ok(result)
}

fn call_prefix(name: &str, scope: &DictionaryScope) -> String {
    format!(
        "{name}(novel {}, {})",
        scope.novel.id,
        scope.target.as_str()
    )
}

fn entry_json(entry: &DictEntry) -> Value {
    json!({
        "src": entry.src,
        "dst": entry.dst,
        "type": entry.kind,
        "note": entry.note,
    })
}

fn list_of<T: DeserializeOwned>(args: &Value, key: &str) -> Result<Vec<T>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(value) => serde_json::from_value(value.clone())
            .map_err(|error| format!("argument '{key}': {error}")),
    }
}

fn matches(entry: &DictEntry, needle: &str) -> bool {
    [&entry.src, &entry.dst, &entry.note]
        .iter()
        .any(|text| text.to_lowercase().contains(needle))
}

fn rejected(issues: &[DictionaryIssue], prefix: String) -> ToolOutput {
    let label = format!("{prefix} → {} lỗi", issues.len());
    output(json!({ "ok": false, "errors": issues }), label)
}

fn scope_of(args: &Value, ctx: &ToolContext, sources: &Sources) -> Result<DictionaryScope, String> {
    let novel_id = required_int(args, "novelId")?;
    let lang = required_str(args, "lang")?;
    let target = TranslationTarget::parse(&lang)
        .ok_or_else(|| format!("argument 'lang' must be VI or EN, not '{lang}'"))?;
    let novel = find_novel(ctx, sources.novels.as_ref(), novel_id)?;
    Ok(DictionaryScope { novel, target })
}

fn term_line(term: &Candidate) -> String {
    let quote = term
        .quotes
        .last()
        .map(|quote| quote.split_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default();
    format!(
        "{}|{}|{}-{}|{}",
        term.text,
        term.count,
        term.first_seq,
        term.last_seq,
        quote.replace('|', " ")
    )
}

pub(super) fn definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "read_novel_dictionary",
            "description": "Read the translation dictionary of one novel for one target language, together with the translation guidelines of the novel.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": { "type": "integer" },
                    "lang": { "type": "string", "enum": ["VI", "EN"], "description": "Target language of the dictionary." },
                    "query": { "type": "string", "description": "Keep only entries whose source, translation or note contains this text." },
                    "offset": { "type": "integer" },
                    "limit": { "type": "integer" }
                },
                "required": ["novelId", "lang"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "scan_novel_terms",
            "description": "Scan every chapter of one novel in code and list the repeated strings that may be names or terms and are neither in the dictionary nor marked by the user as not a term, best first, each with one quote from the text: the sentence that holds the string and the sentences right before and after it. Use it instead of reading chapters to find terms.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": { "type": "integer" },
                    "lang": { "type": "string", "enum": ["VI", "EN"], "description": "Target language of the dictionary." },
                    "offset": { "type": "integer" },
                    "limit": { "type": "integer" }
                },
                "required": ["novelId", "lang"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "diff_novel_dictionary",
            "description": "Check new, changed and removed dictionary entries and preview the diff against the saved dictionary. Never writes; a valid diff becomes a proposal card the user accepts or rejects.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": { "type": "integer" },
                    "lang": { "type": "string", "enum": ["VI", "EN"], "description": "Target language of the dictionary." },
                    "entries": {
                        "type": "array",
                        "description": "Entries to add, or to replace when `src` is already in the dictionary.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "src": { "type": "string", "description": "The term exactly as the source text writes it." },
                                "dst": { "type": "string", "description": "The translation to use in running text." },
                                "type": { "type": "string", "enum": DICT_TYPES },
                                "note": { "type": "string" }
                            },
                            "required": ["src", "dst", "type"],
                            "additionalProperties": false
                        }
                    },
                    "remove": { "type": "array", "items": { "type": "string" }, "description": "The `src` of the entries to delete, for every target language." },
                    "summary": { "type": "string", "description": "One or two sentences for the user about what the change does and why." }
                },
                "required": ["novelId", "lang", "summary"],
                "additionalProperties": false
            }
        }),
    ]
}
