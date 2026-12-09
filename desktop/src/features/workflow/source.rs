use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::novel::translation::models::TranslationTarget;
use crate::features::project::models::ProjectSummary;
use crate::mcp::sources::Sources;
use crate::mcp::sources::knowledge_lang;

const TRANSLATION_KIND: &str = "translation";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChapterSource {
    pub title: String,
    pub paragraphs: Vec<String>,
}

impl ChapterSource {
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
    Ok(ChapterSource { title, paragraphs })
}

pub fn knowledge_of(sources: &Sources, project: &ProjectSummary) -> Result<WireKnowledge, String> {
    sources
        .knowledge
        .get(novel_of(project)?, knowledge_lang(project))
}
