use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::novel::translation::models::TranslationTarget;
use crate::features::project::models::ProjectSummary;
use crate::mcp::sources::Sources;
use crate::mcp::sources::knowledge_lang;

const TRANSLATION_KIND: &str = "translation";
const UNKNOWN_LANGUAGE: &str = "the language of the source text";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChapterSource {
    pub title: String,
    pub lang: String,
    pub paragraphs: Vec<String>,
}

impl ChapterSource {
    pub fn language(&self) -> String {
        language_name(&self.lang)
    }

    pub fn text(&self) -> String {
        self.paragraphs.join("\n")
    }

    pub fn words(&self) -> usize {
        self.paragraphs
            .iter()
            .map(|paragraph| paragraph.split_whitespace().count())
            .sum()
    }
}

pub fn count_words(text: &str) -> usize {
    text.split_whitespace().map(token_words).sum()
}

fn token_words(token: &str) -> usize {
    let ideographs = token.chars().filter(|letter| is_ideograph(*letter)).count();
    let has_word = token
        .chars()
        .any(|letter| letter.is_alphanumeric() && !is_ideograph(letter));
    ideographs + usize::from(has_word || ideographs == 0)
}

fn is_ideograph(letter: char) -> bool {
    matches!(
        letter,
        '\u{3040}'..='\u{30ff}' | '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}'
    )
}

pub fn project_of(sources: &Sources, project_id: i64) -> Result<ProjectSummary, String> {
    sources
        .projects
        .get(project_id)?
        .ok_or_else(|| format!("project {project_id} does not exist"))
}

pub fn novel_of(project: &ProjectSummary) -> Result<i64, String> {
    project
        .novel_id
        .ok_or_else(|| format!("project {} has no novel", project.id))
}

pub fn chapter_source(
    sources: &Sources,
    project: &ProjectSummary,
    chapter_id: &str,
) -> Result<ChapterSource, String> {
    let novel_id = novel_of(project)?;
    let target = project
        .src_lang
        .as_deref()
        .and_then(TranslationTarget::parse)
        .filter(|_| project.src_kind.as_deref() == Some(TRANSLATION_KIND));
    if let Some(target) = target {
        let mut translation = sources.translation.get(novel_id, target.as_str())?;
        let chapter = translation.chapters.remove(chapter_id).ok_or_else(|| {
            format!(
                "chapter {chapter_id} has no {} translation",
                target.as_str()
            )
        })?;
        return Ok(ChapterSource {
            title: chapter.title,
            lang: target.as_str().to_string(),
            paragraphs: chapter
                .paragraphs
                .into_iter()
                .map(|paragraph| paragraph.text)
                .collect(),
        });
    }
    let title = sources
        .novels
        .chapters(novel_id)?
        .into_iter()
        .find(|chapter| chapter.id == chapter_id)
        .map(|chapter| chapter.title)
        .unwrap_or_default();
    let paragraphs = sources
        .novels
        .chapter_read(novel_id, chapter_id)?
        .into_iter()
        .map(|row| row.text)
        .collect();
    Ok(ChapterSource {
        title,
        lang: novel_lang(sources, novel_id)?,
        paragraphs,
    })
}

fn novel_lang(sources: &Sources, novel_id: i64) -> Result<String, String> {
    Ok(sources
        .novels
        .list()?
        .into_iter()
        .find(|novel| novel.id == novel_id)
        .map(|novel| novel.lang)
        .unwrap_or_default())
}

pub fn language_name(code: &str) -> String {
    match code.trim().to_ascii_uppercase().as_str() {
        "VI" => "Vietnamese".to_string(),
        "EN" => "English".to_string(),
        "ZH" => "Chinese".to_string(),
        "JA" => "Japanese".to_string(),
        "KO" => "Korean".to_string(),
        "" => UNKNOWN_LANGUAGE.to_string(),
        other => other.to_string(),
    }
}

pub fn knowledge_of(sources: &Sources, project: &ProjectSummary) -> Result<WireKnowledge, String> {
    sources
        .knowledge
        .get(novel_of(project)?, knowledge_lang(project))
}
