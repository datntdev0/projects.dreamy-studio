use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::novel::knowledge::service::KnowledgeWorkspace;
use crate::features::novel::models::ChapterMatch;
use crate::features::novel::models::ChapterRow;
use crate::features::novel::models::NovelSummary;
use crate::features::novel::models::ParagraphRow;
use crate::features::novel::service::NovelWorkspace;
use crate::features::novel::translation::discovery::scan::Candidate;
use crate::features::novel::translation::models::DictChanges;
use crate::features::novel::translation::models::TranslationTarget;
use crate::features::novel::translation::service::NovelDictionary;
use crate::features::novel::translation::service::NovelTranslation;
use crate::features::novel::translation::service::TranslationWorkspace;
use crate::features::preproduction::lookbook::diff::LookbookIncoming;
use crate::features::preproduction::lookbook::diff::apply_to_book;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::service::LookbookWorkspace;
use crate::features::preproduction::scripting::chapters::ProjectChapter;
use crate::features::preproduction::scripting::chapters::project_chapters;
use crate::features::preproduction::scripting::chapters::with_chapter_units;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::review::cast_of;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::production::storybook::models::BeatDraft;
use crate::features::production::storybook::models::Storybook;
use crate::features::production::storybook::service::StorybookWorkspace;
use crate::features::project::models::ProjectModuleState;
use crate::features::project::models::ProjectSummary;
use crate::features::project::service::ProjectWorkspace;
use crate::mcp::contract::McpScope;
use crate::mcp::contract::McpScopeKind;
use crate::models::error::AppError;

const TRANSLATION_KIND: &str = "translation";
const SOURCE_LANG: &str = "src";
const ENGLISH: &str = "EN";
const VIETNAMESE: &str = "VI";

pub trait NovelSource {
    fn list(&self) -> Result<Vec<NovelSummary>, String>;
    fn chapters(&self, novel_id: i64) -> Result<Vec<ChapterRow>, String>;
    fn chapter_read(&self, novel_id: i64, chapter_id: &str) -> Result<Vec<ParagraphRow>, String>;
    fn search(&self, novel_id: i64, query: &str) -> Result<Vec<ChapterMatch>, String>;
}

pub trait KnowledgeSource {
    fn get(&self, novel_id: i64, lang: &str) -> Result<WireKnowledge, String>;
    fn analyzed_chapters(&self, novel_id: i64, lang: &str) -> Result<Vec<String>, String>;
}

pub trait TranslationSource {
    fn get(&self, novel_id: i64, target: &str) -> Result<NovelTranslation, String>;
    fn translated_chapters(&self, novel_id: i64, target: &str) -> Result<Vec<String>, String>;
    fn dictionary(
        &self,
        novel_id: i64,
        target: TranslationTarget,
    ) -> Result<NovelDictionary, String>;
    fn dictionary_apply(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        changes: DictChanges,
    ) -> Result<(), String>;
    fn occurrences(&self, novel_id: i64, terms: &[String]) -> Result<Vec<usize>, String>;
    fn scan_terms(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        limit: usize,
    ) -> Result<Vec<Candidate>, String>;
}

pub trait ProjectSource {
    fn list(&self) -> Result<Vec<ProjectSummary>, String>;

    fn get(&self, project_id: i64) -> Result<Option<ProjectSummary>, String> {
        Ok(self
            .list()?
            .into_iter()
            .find(|project| project.id == project_id))
    }
}

pub trait ProjectDetailSource {
    fn chapters(&self, project_id: i64) -> Result<Vec<ProjectChapter>, String>;
    fn modules(&self, project_id: i64) -> Result<Vec<ProjectModuleState>, String>;
    fn script(&self, project_id: i64) -> Result<Option<Script>, String>;
    fn unit_apply(
        &self,
        project_id: i64,
        unit_id: &str,
        blocks: Vec<ScriptBlock>,
    ) -> Result<ScriptUnit, String>;
    fn lookbook(&self, project_id: i64) -> Result<Option<LookbookBook>, String>;
    fn lookbook_apply(
        &self,
        project_id: i64,
        entry_id: &str,
        incoming: &LookbookIncoming,
    ) -> Result<(), String>;
    fn storybook(&self, project_id: i64) -> Result<Storybook, String>;
    fn storybook_apply(
        &self,
        project_id: i64,
        unit_id: &str,
        beats: Vec<BeatDraft>,
    ) -> Result<(), String>;
}

pub struct Sources {
    pub novels: Box<dyn NovelSource>,
    pub knowledge: Box<dyn KnowledgeSource>,
    pub translation: Box<dyn TranslationSource>,
    pub projects: Box<dyn ProjectSource>,
    pub details: Box<dyn ProjectDetailSource>,
}

pub fn linked_novel(scope: &McpScope, projects: &dyn ProjectSource) -> Result<Option<i64>, String> {
    let (McpScopeKind::Project, Some(project_id)) = (scope.kind, scope.project_id) else {
        return Ok(None);
    };
    let project = projects
        .get(project_id)?
        .ok_or_else(|| format!("project {project_id} not found"))?;
    Ok(project.novel_id)
}

impl NovelSource for NovelWorkspace {
    fn list(&self) -> Result<Vec<NovelSummary>, String> {
        NovelWorkspace::list(self).map_err(|error| error.to_string())
    }

    fn chapters(&self, novel_id: i64) -> Result<Vec<ChapterRow>, String> {
        NovelWorkspace::chapters(self, novel_id).map_err(|error| error.to_string())
    }

    fn chapter_read(&self, novel_id: i64, chapter_id: &str) -> Result<Vec<ParagraphRow>, String> {
        NovelWorkspace::chapter_read(self, novel_id, chapter_id).map_err(|error| error.to_string())
    }

    fn search(&self, novel_id: i64, query: &str) -> Result<Vec<ChapterMatch>, String> {
        NovelWorkspace::search(self, novel_id, query).map_err(|error| error.to_string())
    }
}

impl KnowledgeSource for KnowledgeWorkspace {
    fn get(&self, novel_id: i64, lang: &str) -> Result<WireKnowledge, String> {
        KnowledgeWorkspace::get(self, novel_id, lang).map_err(|error| error.to_string())
    }

    fn analyzed_chapters(&self, novel_id: i64, lang: &str) -> Result<Vec<String>, String> {
        KnowledgeWorkspace::analyzed_chapters(self, novel_id, lang)
            .map_err(|error| error.to_string())
    }
}

impl TranslationSource for TranslationWorkspace {
    fn get(&self, novel_id: i64, target: &str) -> Result<NovelTranslation, String> {
        TranslationWorkspace::get(self, novel_id, target).map_err(|error| error.to_string())
    }

    fn translated_chapters(&self, novel_id: i64, target: &str) -> Result<Vec<String>, String> {
        TranslationWorkspace::translated_chapters(self, novel_id, target)
            .map_err(|error| error.to_string())
    }

    fn dictionary(
        &self,
        novel_id: i64,
        target: TranslationTarget,
    ) -> Result<NovelDictionary, String> {
        TranslationWorkspace::dictionary_of(self, novel_id, target)
            .map_err(|error| error.to_string())
    }

    fn dictionary_apply(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        changes: DictChanges,
    ) -> Result<(), String> {
        TranslationWorkspace::dictionary_apply(self, novel_id, target, changes)
            .map_err(|error| error.to_string())
    }

    fn occurrences(&self, novel_id: i64, terms: &[String]) -> Result<Vec<usize>, String> {
        TranslationWorkspace::occurrences(self, novel_id, terms).map_err(|error| error.to_string())
    }

    fn scan_terms(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        limit: usize,
    ) -> Result<Vec<Candidate>, String> {
        TranslationWorkspace::scan_terms(self, novel_id, target, limit)
            .map_err(|error| error.to_string())
    }
}

impl ProjectSource for ProjectWorkspace {
    fn list(&self) -> Result<Vec<ProjectSummary>, String> {
        ProjectWorkspace::list(self).map_err(|error| error.to_string())
    }
}

pub struct ProjectDetails {
    projects: ProjectWorkspace,
    scripting: ScriptingWorkspace,
    lookbook: LookbookWorkspace,
    storybook: StorybookWorkspace,
}

impl ProjectDetails {
    pub fn new(projects: ProjectWorkspace) -> Self {
        let scripting = ScriptingWorkspace::new(projects.clone());
        let lookbook = LookbookWorkspace::new(projects.clone());
        let storybook = StorybookWorkspace::new(projects.clone());
        Self {
            projects,
            scripting,
            lookbook,
            storybook,
        }
    }
}

impl ProjectDetailSource for ProjectDetails {
    fn chapters(&self, project_id: i64) -> Result<Vec<ProjectChapter>, String> {
        let root = self.projects.dir().to_path_buf();
        self.projects
            .with_project(project_id, |project, _| project_chapters(&root, project))
            .map_err(|error| error.to_string())
    }

    fn modules(&self, project_id: i64) -> Result<Vec<ProjectModuleState>, String> {
        self.scripting
            .modules(project_id)
            .map_err(|error| error.to_string())
    }

    fn script(&self, project_id: i64) -> Result<Option<Script>, String> {
        let Some(script) = self
            .scripting
            .get(project_id)
            .map_err(|error| error.to_string())?
        else {
            return Ok(None);
        };
        let chapters = self.chapters(project_id)?;
        Ok(Some(with_chapter_units(script, &chapters)))
    }

    fn unit_apply(
        &self,
        project_id: i64,
        unit_id: &str,
        blocks: Vec<ScriptBlock>,
    ) -> Result<ScriptUnit, String> {
        self.scripting
            .unit_apply(project_id, unit_id, blocks)
            .map_err(|error| error.to_string())
    }

    fn lookbook(&self, project_id: i64) -> Result<Option<LookbookBook>, String> {
        self.lookbook
            .get(project_id)
            .map_err(|error| error.to_string())
    }

    fn lookbook_apply(
        &self,
        project_id: i64,
        entry_id: &str,
        incoming: &LookbookIncoming,
    ) -> Result<(), String> {
        self.lookbook
            .update(project_id, |book| {
                apply_to_book(book, entry_id, incoming).map_err(AppError::invalid)
            })
            .map_err(|error| error.to_string())
    }

    fn storybook(&self, project_id: i64) -> Result<Storybook, String> {
        self.storybook
            .get(project_id)
            .map_err(|error| error.to_string())
    }

    fn storybook_apply(
        &self,
        project_id: i64,
        unit_id: &str,
        beats: Vec<BeatDraft>,
    ) -> Result<(), String> {
        self.storybook
            .apply_beats(project_id, unit_id, beats)
            .map(|_| ())
            .map_err(|error| error.to_string())
    }
}

pub fn project_cast(script: &Script) -> Vec<CastMember> {
    cast_of(&script.cfg.preset, &script.cast)
}

pub fn knowledge_lang(project: &ProjectSummary) -> &'static str {
    if project.src_kind.as_deref() != Some(TRANSLATION_KIND) {
        return SOURCE_LANG;
    }
    if project.src_lang.as_deref() == Some(ENGLISH) {
        ENGLISH
    } else {
        VIETNAMESE
    }
}
