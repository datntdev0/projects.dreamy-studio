use crate::features::novel::knowledge::models::KnowledgeEntity;
use crate::features::novel::knowledge::models::KnowledgeEvidence;
use crate::features::novel::knowledge::models::KnowledgeFact;
use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::novel::knowledge::models::KnowledgeLang;
use crate::features::novel::knowledge::service::parse_lang;
use crate::features::novel::models::ChapterMatch;
use crate::features::novel::models::ChapterRow;
use crate::features::novel::models::NovelSummary;
use crate::features::novel::models::ParagraphRow;
use crate::features::novel::models::SearchHit;
use crate::features::novel::progress::knowledge_langs;
use crate::features::novel::progress::translation_langs;
use crate::features::novel::service::MAX_SEARCH_HITS;
use crate::features::novel::translation::models::TranslationTarget;
use crate::features::novel::translation::service::ChapterTranslation;
use crate::features::novel::translation::service::search_translation;
use crate::mcp::sources::Sources;
use crate::mcp::tools::ToolContext;
use crate::mcp::tools::ToolOutput;
use crate::mcp::tools::helpers::args::optional_int;
use crate::mcp::tools::helpers::args::optional_str;
use crate::mcp::tools::helpers::args::output;
use crate::mcp::tools::helpers::args::required_int;
use crate::mcp::tools::helpers::args::required_str;
use crate::mcp::tools::helpers::paging::next_offset;
use crate::mcp::tools::helpers::paging::next_position;
use crate::mcp::tools::helpers::paging::offset_limit;
use crate::mcp::tools::helpers::paging::page_bounds;
use crate::mcp::tools::helpers::scope::allowed;
use crate::mcp::tools::helpers::scope::chapter_by_seq;
use crate::mcp::tools::helpers::scope::find_novel;
use crate::mcp::tools::helpers::scope::novel_limit;
use serde_json::Map;
use serde_json::Value;
use serde_json::json;
use std::collections::BTreeSet;
use std::collections::HashSet;

pub const OUTLINE_PAGE: usize = 50;
pub const PAGE_ENTITIES: usize = 80;
pub const MAX_PAGE_ENTITIES: usize = 400;
pub const PAGE_SEARCH_CHAPTERS: usize = 20;
pub const MAX_PAGE_SEARCH_CHAPTERS: usize = 100;
const SOURCE_LANG: &str = "src";

struct LangProgress {
    lang: &'static str,
    chapters: Vec<i64>,
}

struct NovelProgress {
    translation: Vec<LangProgress>,
    analysis: Vec<LangProgress>,
}

pub(super) fn list_novel(ctx: &ToolContext, sources: &Sources) -> Result<ToolOutput, String> {
    let limit = novel_limit(ctx)?;
    let novels = sources.novels.list()?;
    let items: Vec<Value> = novels
        .iter()
        .filter(|novel| allowed(limit, novel.id))
        .map(novel_list_json)
        .collect();
    let label = format!("list_novel() → {} novel", items.len());
    Ok(output(Value::Array(items), label))
}

pub(super) fn read_novel(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let novel_id = required_int(args, "novelId")?;
    let from = optional_int(args, "from")?;
    let to = optional_int(args, "to")?;
    let novel = find_novel(ctx, sources.novels.as_ref(), novel_id)?;
    let chapters = sources.novels.chapters(novel_id)?;
    let progress = progress_of(sources, &novel, &chapters)?;
    let (page, next) = outline_page(&chapters, from, to);
    let outline: Vec<Value> = page.into_iter().map(chapter_json).collect();
    let label = format!(
        "read_novel(novel {novel_id}) → {}/{} chương",
        outline.len(),
        chapters.len()
    );
    let value = json!({
        "novelId": novel.id,
        "title": novel.title,
        "name": novel.name,
        "author": novel.author,
        "lang": novel.lang,
        "description": novel.description,
        "tags": novel.tags,
        "chapterCount": chapters.len(),
        "translation": detailed_json(&progress.translation),
        "analysis": detailed_json(&progress.analysis),
        "chapters": outline,
        "next": next,
    });
    Ok(output(value, label))
}

pub(super) fn read_novel_chapter(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let novel_id = required_int(args, "novelId")?;
    let seq = required_int(args, "chapter")?;
    let target = chapter_target(args)?;
    let from = optional_int(args, "from")?;
    let to = optional_int(args, "to")?;
    let novels = sources.novels.as_ref();
    find_novel(ctx, novels, novel_id)?;
    let chapter = chapter_by_seq(novels, novel_id, seq)?;
    let rows = novels.chapter_read(novel_id, &chapter.id)?;
    let translated = match target {
        Some(target) => Some(chapter_translation(sources, novel_id, &chapter, target)?),
        None => None,
    };
    let total = rows.len();
    let (start, end) = page_bounds(total, from, to);
    let paragraphs: Vec<Value> = rows[start.saturating_sub(1)..end]
        .iter()
        .map(|row| paragraph_json(row, translated.as_ref()))
        .collect();
    let lang = target.map_or(SOURCE_LANG, TranslationTarget::as_str);
    let title = translated
        .as_ref()
        .map_or(chapter.title.as_str(), |item| item.title.as_str());
    let label = format!(
        "read_novel_chapter(novel {novel_id}, ch {seq}, {lang}, ¶{start}–{end}) → {} đoạn",
        paragraphs.len()
    );
    let value = json!({
        "novelId": novel_id,
        "chapter": seq,
        "lang": lang,
        "title": title,
        "total": total,
        "from": start,
        "to": end,
        "paragraphs": paragraphs,
        "next": next_position(end, total),
    });
    Ok(output(value, label))
}

fn chapter_target(args: &Value) -> Result<Option<TranslationTarget>, String> {
    match optional_str(args, "lang")?.as_deref() {
        None | Some(SOURCE_LANG) => Ok(None),
        Some(raw) => TranslationTarget::parse(raw)
            .map(Some)
            .ok_or_else(|| format!("unsupported lang '{raw}'; use src, VI or EN")),
    }
}

fn chapter_translation(
    sources: &Sources,
    novel_id: i64,
    chapter: &ChapterRow,
    target: TranslationTarget,
) -> Result<ChapterTranslation, String> {
    sources
        .translation
        .get(novel_id, target.as_str())?
        .chapters
        .remove(&chapter.id)
        .ok_or_else(|| {
            format!(
                "chapter {} has no {} translation yet",
                chapter.seq,
                target.as_str()
            )
        })
}

fn paragraph_json(row: &ParagraphRow, translated: Option<&ChapterTranslation>) -> Value {
    let Some(translated) = translated else {
        return json!({ "p": row.n, "text": row.text });
    };
    let own = translated.paragraphs.get(row.n.saturating_sub(1));
    let mut value = json!({ "p": row.n, "text": own.map(|item| item.text.as_str()) });
    if let Some(note) = own
        .map(|item| item.note.as_str())
        .filter(|note| !note.is_empty())
    {
        value["note"] = json!(note);
    }
    value
}

fn novel_list_json(novel: &NovelSummary) -> Value {
    json!({
        "novelId": novel.id,
        "title": novel.title,
        "name": novel.name,
        "author": novel.author,
        "lang": novel.lang,
        "tags": novel.tags,
        "chapterCount": novel.chapter_count,
        "translated": novel.translated,
        "analyzed": novel.analyzed,
    })
}

fn chapter_json(chapter: &ChapterRow) -> Value {
    json!({
        "chapter": chapter.seq,
        "title": chapter.title,
        "words": chapter.word_count,
    })
}

fn detailed_json(progress: &[LangProgress]) -> Value {
    let details: Map<String, Value> = progress
        .iter()
        .map(|item| {
            let detail = json!({
                "count": item.chapters.len(),
                "chapters": chapter_ranges(&item.chapters),
            });
            (item.lang.to_string(), detail)
        })
        .collect();
    Value::Object(details)
}

fn outline_page(
    chapters: &[ChapterRow],
    from: Option<i64>,
    to: Option<i64>,
) -> (Vec<&ChapterRow>, Value) {
    let first = from.unwrap_or(i64::MIN);
    let last = to.unwrap_or(i64::MAX);
    let mut wanted = chapters
        .iter()
        .filter(|chapter| chapter.seq >= first && chapter.seq <= last);
    let page: Vec<&ChapterRow> = wanted.by_ref().take(OUTLINE_PAGE).collect();
    let next = wanted
        .next()
        .map_or(Value::Null, |chapter| json!(chapter.seq));
    (page, next)
}

fn progress_of(
    sources: &Sources,
    novel: &NovelSummary,
    chapters: &[ChapterRow],
) -> Result<NovelProgress, String> {
    let targets: Vec<&'static str> = translation_langs(&novel.lang)
        .into_iter()
        .map(TranslationTarget::as_str)
        .collect();
    let langs: Vec<&'static str> = knowledge_langs(&novel.lang)
        .into_iter()
        .map(KnowledgeLang::as_str)
        .collect();
    let translation = langs_progress(chapters, &targets, |lang| {
        sources.translation.translated_chapters(novel.id, lang)
    })?;
    let analysis = langs_progress(chapters, &langs, |lang| {
        sources.knowledge.analyzed_chapters(novel.id, lang)
    })?;
    Ok(NovelProgress {
        translation,
        analysis,
    })
}

fn langs_progress(
    chapters: &[ChapterRow],
    langs: &[&'static str],
    done: impl Fn(&str) -> Result<Vec<String>, String>,
) -> Result<Vec<LangProgress>, String> {
    langs
        .iter()
        .map(|lang| {
            let ids: HashSet<String> = done(lang)?.into_iter().collect();
            Ok(LangProgress {
                lang,
                chapters: chapter_seqs(chapters, &ids),
            })
        })
        .collect()
}

fn chapter_seqs(chapters: &[ChapterRow], ids: &HashSet<String>) -> Vec<i64> {
    let mut seqs: Vec<i64> = chapters
        .iter()
        .filter(|chapter| ids.contains(&chapter.id))
        .map(|chapter| chapter.seq)
        .collect();
    seqs.sort_unstable();
    seqs
}

fn chapter_ranges(seqs: &[i64]) -> String {
    let mut ranges: Vec<(i64, i64)> = Vec::new();
    for &seq in seqs {
        match ranges.last_mut() {
            Some((_, end)) if *end + 1 == seq => *end = seq,
            _ => ranges.push((seq, seq)),
        }
    }
    ranges
        .iter()
        .map(|&(start, end)| range_text(start, end))
        .collect::<Vec<_>>()
        .join(",")
}

fn range_text(start: i64, end: i64) -> String {
    if start == end {
        start.to_string()
    } else {
        format!("{start}-{end}")
    }
}

pub(super) fn read_novel_knowledge(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let novel_id = required_int(args, "novelId")?;
    let raw_lang = required_str(args, "lang")?;
    let lang = parse_lang(&raw_lang).map_err(|error| error.to_string())?;
    let query = optional_str(args, "query")?
        .map(|text| text.trim().to_lowercase())
        .filter(|text| !text.is_empty());
    let kind = optional_str(args, "type")?;
    let (offset, limit) = offset_limit(args, PAGE_ENTITIES, MAX_PAGE_ENTITIES)?;
    find_novel(ctx, sources.novels.as_ref(), novel_id)?;
    let knowledge = sources.knowledge.get(novel_id, lang.as_str())?;
    let entities: Vec<&KnowledgeEntity> = knowledge
        .items
        .iter()
        .filter_map(|item| match item {
            KnowledgeItem::Entity(entity) => Some(entity),
            KnowledgeItem::Fact(_) => None,
        })
        .filter(|entity| kind.as_deref().is_none_or(|key| entity.entity_type == key))
        .filter(|entity| {
            query
                .as_deref()
                .is_none_or(|text| matches_query(entity, text))
        })
        .collect();
    let total = entities.len();
    let page: Vec<&KnowledgeEntity> = entities.into_iter().skip(offset).take(limit).collect();
    let end = offset + page.len();
    let ids: HashSet<&str> = page.iter().map(|entity| entity.id.as_str()).collect();
    let facts: Vec<Value> = knowledge
        .items
        .iter()
        .filter_map(|item| match item {
            KnowledgeItem::Fact(fact) if touches(fact, &ids) => Some(fact_json(fact)),
            _ => None,
        })
        .collect();
    let next = next_offset(end, total);
    let label = format!(
        "read_novel_knowledge(novel {novel_id}, {}) → {} thực thể, {} sự kiện",
        lang.as_str(),
        page.len(),
        facts.len()
    );
    let value = json!({
        "lang": lang.as_str(),
        "types": knowledge.ontology.types.iter().map(|item| item.key.as_str()).collect::<Vec<_>>(),
        "predicates": knowledge.ontology.predicates.iter().map(|item| item.key.as_str()).collect::<Vec<_>>(),
        "entities": page.iter().map(|entity| entity_json(entity)).collect::<Vec<_>>(),
        "facts": facts,
        "total": total,
        "next": next,
    });
    Ok(output(value, label))
}

pub(super) fn search_novel(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let novel_id = required_int(args, "novelId")?;
    let raw_query = required_str(args, "query")?;
    let target = chapter_target(args)?;
    let (offset, limit) = offset_limit(args, PAGE_SEARCH_CHAPTERS, MAX_PAGE_SEARCH_CHAPTERS)?;
    let query = raw_query.trim();
    if query.is_empty() {
        return Err("argument 'query' must not be empty".to_string());
    }
    find_novel(ctx, sources.novels.as_ref(), novel_id)?;
    let matches = search_matches(sources, novel_id, query, target)?;
    let paragraph_hits: usize = matches.iter().map(|item| item.hits.len()).sum();
    let title_hits = matches.iter().filter(|item| item.title_match).count();
    let hits = paragraph_hits + title_hits;
    let total = matches.len();
    let page: Vec<Value> = matches
        .iter()
        .skip(offset)
        .take(limit)
        .map(match_json)
        .collect();
    let end = offset + page.len();
    let lang = target.map_or(SOURCE_LANG, TranslationTarget::as_str);
    let label = format!(
        "search_novel(novel {novel_id}, {lang}, \"{query}\") → {hits} kết quả, {total} chương"
    );
    let value = json!({
        "novelId": novel_id,
        "lang": lang,
        "query": query,
        "hits": hits,
        "total": total,
        "limited": paragraph_hits >= MAX_SEARCH_HITS,
        "chapters": page,
        "next": next_offset(end, total),
    });
    Ok(output(value, label))
}

fn search_matches(
    sources: &Sources,
    novel_id: i64,
    query: &str,
    target: Option<TranslationTarget>,
) -> Result<Vec<ChapterMatch>, String> {
    let Some(target) = target else {
        return sources.novels.search(novel_id, query);
    };
    let chapters = sources.novels.chapters(novel_id)?;
    let translation = sources.translation.get(novel_id, target.as_str())?;
    Ok(search_translation(&chapters, &translation, query))
}

fn match_json(found: &ChapterMatch) -> Value {
    json!({
        "chapter": found.seq,
        "title": found.title,
        "titleMatch": found.title_match,
        "hits": found.hits.iter().map(hit_json).collect::<Vec<_>>(),
    })
}

fn hit_json(hit: &SearchHit) -> Value {
    json!({ "p": hit.n, "text": hit.text })
}

fn matches_query(entity: &KnowledgeEntity, query: &str) -> bool {
    std::iter::once(&entity.name)
        .chain(&entity.titles)
        .chain(&entity.aliases)
        .any(|text| text.to_lowercase().contains(query))
}

fn touches(fact: &KnowledgeFact, ids: &HashSet<&str>) -> bool {
    ids.contains(fact.subject.as_str())
        || fact
            .object
            .as_deref()
            .is_some_and(|object| ids.contains(object))
}

fn entity_json(entity: &KnowledgeEntity) -> Value {
    json!({
        "id": entity.id,
        "type": entity.entity_type,
        "name": entity.name,
        "titles": entity.titles,
        "aliases": entity.aliases,
        "chapters": chapters_of(&entity.ev),
    })
}

fn fact_json(fact: &KnowledgeFact) -> Value {
    json!({
        "id": fact.id,
        "pred": fact.pred,
        "subject": fact.subject,
        "object": fact.object,
        "chapters": chapters_of(&fact.ev),
    })
}

fn chapters_of(evidence: &[KnowledgeEvidence]) -> Vec<i64> {
    let chapters: BTreeSet<i64> = evidence.iter().map(|item| item.chapter).collect();
    chapters.into_iter().collect()
}

fn novel_id_property() -> Value {
    json!({ "type": "integer", "description": "Novel id." })
}

fn position_property(description: &str) -> Value {
    json!({ "type": "integer", "minimum": 1, "description": description })
}

pub(super) fn definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "read_novel",
            "description": "List the novels, or read one novel's metadata, progress and chapter outline.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": { "type": "integer", "description": "Leave out to list the novels." },
                    "from": position_property("First outline chapter."),
                    "to": position_property("Last outline chapter.")
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "read_novel_chapter",
            "description": "Read the paragraphs of one chapter in the source language or a translation.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": novel_id_property(),
                    "chapter": { "type": "integer", "description": "Chapter number." },
                    "lang": { "type": "string", "enum": ["src", "VI", "EN"], "description": "Default src." },
                    "from": position_property("First paragraph."),
                    "to": position_property("Last paragraph.")
                },
                "required": ["novelId", "chapter"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "read_novel_knowledge",
            "description": "Read the entities and facts of one novel's knowledge base.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": novel_id_property(),
                    "lang": { "type": "string", "enum": ["src", "VI", "EN"] },
                    "query": { "type": "string", "description": "Match name, titles or aliases." },
                    "type": { "type": "string", "description": "Entity type key." },
                    "offset": { "type": "integer", "minimum": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 400 }
                },
                "required": ["novelId", "lang"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "search_novel",
            "description": "Search the chapter titles and paragraphs of one novel in the source language or a translation.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "novelId": novel_id_property(),
                    "query": { "type": "string", "minLength": 1, "description": "Text to find, case-insensitive." },
                    "lang": { "type": "string", "enum": ["src", "VI", "EN"], "description": "Default src." },
                    "offset": { "type": "integer", "minimum": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 100 }
                },
                "required": ["novelId", "query"],
                "additionalProperties": false
            }
        }),
    ]
}
