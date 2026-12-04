use crate::features::assistant::models::AssistantScope;
use crate::features::assistant::models::ScopeKind;
use crate::features::library::models::LibraryVoice;
use crate::features::library::service::LibraryWorkspace;
use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::novel::knowledge::service::KnowledgeWorkspace;
use crate::features::novel::models::ChapterRow;
use crate::features::novel::models::NovelSummary;
use crate::features::novel::models::ParagraphRow;
use crate::features::novel::service::NovelWorkspace;
use crate::features::novel::translation::service::NovelTranslation;
use crate::features::novel::translation::service::TranslationWorkspace;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::PipelineSnapshot;
use crate::features::pipeline::repository::PipelineRepository;
use crate::features::preproduction::scripting::chapters::ProjectChapter;
use crate::features::preproduction::scripting::chapters::project_chapters;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::production::audiobook::models::Audiobook;
use crate::features::production::audiobook::service::AudiobookWorkspace;
use crate::features::project::models::ProjectModuleState;
use crate::features::project::models::ProjectSummary;
use crate::features::project::service::ProjectWorkspace;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::infra::storage::database::Database;
use std::path::PathBuf;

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

pub trait ScriptSource {
    fn chapters(&self, project_id: i64) -> Result<Vec<ProjectChapter>, String>;
    fn script(&self, project_id: i64) -> Result<Option<Script>, String>;
    fn modules(&self, project_id: i64) -> Result<Vec<ProjectModuleState>, String>;
}

pub trait AudiobookSource {
    fn book(&self, project_id: i64) -> Result<Option<Audiobook>, String>;
}

pub trait VoiceSource {
    fn list(&self) -> Result<Vec<LibraryVoice>, String>;
}

pub trait PipelineSource {
    fn history(&self, owner: Option<JobOwner>, limit: i64)
    -> Result<Vec<PipelineSnapshot>, String>;
    fn snapshot(&self, pipeline_id: i64) -> Result<Option<PipelineSnapshot>, String>;
}

pub struct Sources {
    pub novels: Box<dyn NovelSource>,
    pub knowledge: Box<dyn KnowledgeSource>,
    pub translation: Box<dyn TranslationSource>,
    pub projects: Box<dyn ProjectSource>,
    pub scripts: Box<dyn ScriptSource>,
    pub audiobooks: Box<dyn AudiobookSource>,
    pub voices: Box<dyn VoiceSource>,
    pub pipelines: Box<dyn PipelineSource>,
}

pub fn linked_novel(
    scope: &AssistantScope,
    projects: &dyn ProjectSource,
) -> Result<Option<i64>, String> {
    let (ScopeKind::Project, Some(project_id)) = (scope.kind, scope.project_id) else {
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

pub struct ProjectScripts {
    projects: ProjectWorkspace,
    scripting: ScriptingWorkspace,
}

impl ProjectScripts {
    pub fn new(projects: ProjectWorkspace) -> Self {
        let scripting = ScriptingWorkspace::new(projects.clone());
        Self {
            projects,
            scripting,
        }
    }
}

impl ScriptSource for ProjectScripts {
    fn chapters(&self, project_id: i64) -> Result<Vec<ProjectChapter>, String> {
        let root = self.projects.dir().to_path_buf();
        self.projects
            .with_project(project_id, |project, _| project_chapters(&root, project))
            .map_err(|error| error.to_string())
    }

    fn script(&self, project_id: i64) -> Result<Option<Script>, String> {
        self.scripting
            .get(project_id)
            .map_err(|error| error.to_string())
    }

    fn modules(&self, project_id: i64) -> Result<Vec<ProjectModuleState>, String> {
        self.scripting
            .modules(project_id)
            .map_err(|error| error.to_string())
    }
}

impl AudiobookSource for AudiobookWorkspace {
    fn book(&self, project_id: i64) -> Result<Option<Audiobook>, String> {
        AudiobookWorkspace::get(self, project_id).map_err(|error| error.to_string())
    }
}

impl VoiceSource for LibraryWorkspace {
    fn list(&self) -> Result<Vec<LibraryVoice>, String> {
        LibraryWorkspace::voice_list(self).map_err(|error| error.to_string())
    }
}

pub struct WorkspacePipelines {
    dir: PathBuf,
}

impl WorkspacePipelines {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    fn read<T>(
        &self,
        query: impl FnOnce(&PipelineRepository) -> rusqlite::Result<T>,
    ) -> Result<T, String> {
        let database = Database::open_read_only(&self.dir.join(WORKSPACE_DB_FILE))
            .map_err(|error| error.to_string())?;
        query(&PipelineRepository::new(database.connection())).map_err(|error| error.to_string())
    }
}

impl PipelineSource for WorkspacePipelines {
    fn history(
        &self,
        owner: Option<JobOwner>,
        limit: i64,
    ) -> Result<Vec<PipelineSnapshot>, String> {
        self.read(|repository| repository.list_history(owner, limit))
    }

    fn snapshot(&self, pipeline_id: i64) -> Result<Option<PipelineSnapshot>, String> {
        self.read(|repository| repository.snapshot(pipeline_id))
    }
}
