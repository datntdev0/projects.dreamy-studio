use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::novel::knowledge::service::KnowledgeWorkspace;
use crate::features::novel::models::ChapterRow;
use crate::features::novel::models::NovelSummary;
use crate::features::novel::models::ParagraphRow;
use crate::features::novel::service::NovelWorkspace;
use crate::features::novel::translation::service::NovelTranslation;
use crate::features::novel::translation::service::TranslationWorkspace;
use crate::features::preproduction::scripting::chapters::ProjectChapter;
use crate::features::preproduction::scripting::chapters::project_chapters;
use crate::features::preproduction::scripting::chapters::with_chapter_units;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::review::cast_of;
use crate::features::preproduction::scripting::review::kb_characters;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::project::models::ProjectModuleState;
use crate::features::project::models::ProjectSummary;
use crate::features::project::service::ProjectWorkspace;
use crate::mcp::contract::McpScope;
use crate::mcp::contract::McpScopeKind;

const TRANSLATION_KIND: &str = "translation";
const SOURCE_LANG: &str = "src";
const ENGLISH: &str = "EN";
const VIETNAMESE: &str = "VI";

pub trait NovelSource {
    fn list(&self) -> Result<Vec<NovelSummary>, String>;
    fn chapters(&self, novel_id: i64) -> Result<Vec<ChapterRow>, String>;
    fn chapter_read(&self, novel_id: i64, chapter_id: &str) -> Result<Vec<ParagraphRow>, String>;
}

pub trait KnowledgeSource {
    fn get(&self, novel_id: i64, lang: &str) -> Result<WireKnowledge, String>;
    fn analyzed_chapters(&self, novel_id: i64, lang: &str) -> Result<Vec<String>, String>;
}

pub trait TranslationSource {
    fn get(&self, novel_id: i64, target: &str) -> Result<NovelTranslation, String>;
    fn translated_chapters(&self, novel_id: i64, target: &str) -> Result<Vec<String>, String>;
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
    fn unit_save(&self, project_id: i64, unit: ScriptUnit, seq: i64) -> Result<(), String>;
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
}

impl ProjectSource for ProjectWorkspace {
    fn list(&self) -> Result<Vec<ProjectSummary>, String> {
        ProjectWorkspace::list(self).map_err(|error| error.to_string())
    }
}

pub struct ProjectDetails {
    projects: ProjectWorkspace,
    scripting: ScriptingWorkspace,
}

impl ProjectDetails {
    pub fn new(projects: ProjectWorkspace) -> Self {
        let scripting = ScriptingWorkspace::new(projects.clone());
        Self {
            projects,
            scripting,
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

    fn unit_save(&self, project_id: i64, unit: ScriptUnit, seq: i64) -> Result<(), String> {
        self.scripting
            .unit_save(project_id, unit, seq)
            .map_err(|error| error.to_string())
    }
}

pub fn project_cast(
    project: &ProjectSummary,
    script: &Script,
    sources: &Sources,
) -> Result<Vec<CastMember>, String> {
    if let Some(cast) = &script.cast {
        return Ok(cast_of(&script.cfg.preset, &[], cast));
    }
    let knowledge = match project.novel_id {
        Some(novel_id) => Some(sources.knowledge.get(novel_id, knowledge_lang(project))?),
        None => None,
    };
    let characters = knowledge.as_ref().map(kb_characters).unwrap_or_default();
    Ok(cast_of(&script.cfg.preset, &characters, &script.extra_cast))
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
