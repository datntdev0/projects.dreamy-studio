use crate::features::novel::models::NovelErrorCode;
use crate::features::novel::service::cover_data_url;
use crate::features::novel::service::parse_cover_data_url;
use crate::features::novel::translation::models::TranslationTarget;
use crate::features::project::catalog::is_creatable;
use crate::features::project::catalog::uses_novel;
use crate::features::project::files::PROJECTS_DIR;
use crate::features::project::files::ProjectFiles;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectErrorCode;
use crate::features::project::models::ProjectInput;
use crate::features::project::models::ProjectPatch;
use crate::features::project::models::ProjectResult;
use crate::features::project::models::ProjectSummary;
use crate::features::project::repository::NewProject;
use crate::features::project::repository::ProjectRepository;
use crate::features::project::repository::ProjectRow;
use crate::features::settings::prompts::styles::DEFAULT_STYLE_ID;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::features::workspace::repository::format_timestamp;
use crate::features::workspace::session::WorkspaceSession;
use crate::infra::storage::database::Database;
use crate::models::error::Error;
use crate::models::error::ErrorCode;
use crate::models::media::image::CoverKind;
use chrono::Utc;
use rusqlite::TransactionBehavior;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::MutexGuard;

fn now_text() -> String {
    format_timestamp(Utc::now())
}

fn lock(mutex: &Mutex<()>) -> MutexGuard<'_, ()> {
    match mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

fn parse_cover(data_url: &str) -> ProjectResult<(CoverKind, Vec<u8>)> {
    parse_cover_data_url(data_url).map_err(|error| {
        let code = match error.code {
            NovelErrorCode::CoverTooLarge => ProjectErrorCode::CoverTooLarge,
            _ => ProjectErrorCode::CoverInvalid,
        };
        ProjectError::new(code, error.detail)
    })
}

fn clean_name(name: &str) -> ProjectResult<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(ProjectError::invalid("name must not be empty"));
    }
    Ok(name.to_string())
}

fn clean_art_style(art_style: &str) -> String {
    match art_style.trim() {
        "" => DEFAULT_STYLE_ID.to_string(),
        trimmed => trimmed.to_string(),
    }
}

#[derive(Debug, Clone, Default)]
pub struct ProjectService {
    gate: Arc<Mutex<()>>,
}

impl ProjectService {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn open(&self, session: &WorkspaceSession) -> ProjectResult<ProjectWorkspace> {
        match session.current() {
            Some(current) => Ok(ProjectWorkspace::with_gate(
                PathBuf::from(current.path),
                self.gate.clone(),
            )),
            None => Err(ProjectError::new(
                ProjectErrorCode::NoWorkspace,
                "no workspace is open",
            )),
        }
    }
}

#[derive(Debug, Clone)]
pub struct ProjectWorkspace {
    dir: PathBuf,
    gate: Arc<Mutex<()>>,
}

impl ProjectWorkspace {
    pub fn with_gate(dir: PathBuf, gate: Arc<Mutex<()>>) -> Self {
        Self { dir, gate }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn project_dir(&self, id: i64) -> ProjectResult<PathBuf> {
        self.with_project(id, |_, dir| Ok(dir.to_path_buf()))
    }

    pub fn media_file(&self, path: &Path) -> Option<PathBuf> {
        let root = fs::canonicalize(self.dir.join(PROJECTS_DIR)).ok()?;
        let file = fs::canonicalize(path).ok()?;
        (file.starts_with(&root) && file.is_file()).then_some(file)
    }

    pub fn list(&self) -> ProjectResult<Vec<ProjectSummary>> {
        let db = self.database()?;
        Ok(ProjectRepository::new(db.connection()).list()?)
    }

    pub fn create(&self, input: ProjectInput) -> ProjectResult<ProjectSummary> {
        let name = clean_name(&input.name)?;
        if !is_creatable(&input.template) {
            return Err(ProjectError::invalid("unsupported project template"));
        }
        if input.novel_id.is_some() && !uses_novel(&input.template) {
            return Err(ProjectError::invalid("this template does not use a novel"));
        }
        if input.novel_id.is_none() && input.src_kind.is_some() {
            return Err(ProjectError::invalid("source settings require a novel"));
        }
        let src_kind = match (&input.novel_id, input.src_kind.as_deref()) {
            (Some(_), None) => Some("original"),
            (Some(_), Some("original" | "translation")) => input.src_kind.as_deref(),
            (Some(_), Some(_)) => {
                return Err(ProjectError::invalid("unsupported source text kind"));
            }
            (None, _) => None,
        };
        let description = input.description.trim().to_string();
        let art_style = clean_art_style(&input.art_style);
        let _gate = lock(&self.gate);
        let mut db = self.database()?;
        let tx = db
            .connection_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let repo = ProjectRepository::new(&tx);
        let src_lang = match input.novel_id {
            Some(id) => {
                let lang = repo.novel_lang(id)?.ok_or_else(|| {
                    ProjectError::new(
                        ProjectErrorCode::NovelNotFound,
                        format!("novel {id} does not exist"),
                    )
                })?;
                Some(source_lang(src_kind, &lang, input.src_lang.as_deref())?)
            }
            None => None,
        };
        let files = self.files();
        let created = Utc::now();
        let now = format_timestamp(created);
        let id = repo.insert(&NewProject {
            name: &name,
            template: &input.template,
            description: &description,
            art_style: &art_style,
            novel_id: input.novel_id,
            src_kind,
            src_lang: src_lang.as_deref(),
            now: &now,
            created_ms: created.timestamp_millis(),
        })?;
        let folder = format!("{PROJECTS_DIR}/{id}");
        if let Err(error) = files.create_dir(&folder) {
            drop(tx);
            return Err(error);
        }
        let summary = ProjectRepository::new(&tx)
            .find_summary(id)?
            .ok_or_else(|| ProjectError::not_found("new project disappeared"))?;
        if let Err(error) = tx.commit() {
            let _ = files.remove_dir(&folder);
            return Err(error.into());
        }
        Ok(summary)
    }

    pub fn duplicate(&self, id: i64, name: &str) -> ProjectResult<ProjectSummary> {
        let name = clean_name(name)?;
        let _gate = lock(&self.gate);
        let mut db = self.database()?;
        let tx = db
            .connection_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let repo = ProjectRepository::new(&tx);
        let source = require_summary(&repo, id)?;
        let created = Utc::now();
        let now = format_timestamp(created);
        let copy_id = repo.insert(&NewProject {
            name: &name,
            template: &source.template,
            description: &source.description,
            art_style: &source.art_style,
            novel_id: source.novel_id,
            src_kind: source.src_kind.as_deref(),
            src_lang: source.src_lang.as_deref(),
            now: &now,
            created_ms: created.timestamp_millis(),
        })?;
        let files = self.files();
        let folder = format!("{PROJECTS_DIR}/{copy_id}");
        files.adopt_legacy_cover(id)?;
        if let Err(error) = files.copy_dir(&source.folder, &folder) {
            drop(tx);
            let _ = files.remove_dir(&folder);
            return Err(error);
        }
        let summary = require_summary(&ProjectRepository::new(&tx), copy_id)?;
        if let Err(error) = tx.commit() {
            let _ = files.remove_dir(&folder);
            return Err(error.into());
        }
        Ok(summary)
    }

    pub fn update(&self, id: i64, patch: ProjectPatch) -> ProjectResult<ProjectSummary> {
        let name = patch.name.as_deref().map(clean_name).transpose()?;
        let description = patch.description.map(|value| value.trim().to_string());
        let art_style = patch.art_style.as_deref().map(clean_art_style);
        let _gate = lock(&self.gate);
        let mut db = self.database()?;
        let tx = db
            .connection_mut()
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let repo = ProjectRepository::new(&tx);
        let mut row = require_project(&repo, id)?;
        if let Some(name) = name {
            row.name = name;
        }
        if let Some(description) = description {
            row.description = description;
        }
        if let Some(art_style) = art_style {
            row.art_style = art_style;
        }
        repo.update(&row, &now_text())?;
        let summary = repo
            .find_summary(id)?
            .ok_or_else(|| ProjectError::not_found(format!("project {id} does not exist")))?;
        tx.commit()?;
        Ok(summary)
    }

    pub fn archive(&self, ids: &[i64], archived: bool) -> ProjectResult<()> {
        let _gate = lock(&self.gate);
        let mut db = self.database()?;
        let tx = db.connection_mut().transaction()?;
        let repo = ProjectRepository::new(&tx);
        let now = now_text();
        for id in ids {
            if repo.find_project(*id)?.is_some() {
                repo.archive(*id, archived, &now)?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn delete(&self, ids: &[i64]) -> ProjectResult<usize> {
        let _gate = lock(&self.gate);
        let mut db = self.database()?;
        let tx = db.connection_mut().transaction()?;
        let repo = ProjectRepository::new(&tx);
        let mut folders = Vec::new();
        let mut removed = 0;
        let mut gone = Vec::new();
        for id in ids
            .iter()
            .copied()
            .collect::<std::collections::BTreeSet<_>>()
        {
            if let Some(project) = repo.find_project(id)? {
                folders.push(project.folder);
                removed += usize::from(repo.delete(id)?);
                gone.push(id);
            }
        }
        tx.commit()?;
        for folder in folders {
            self.files().remove_dir(&folder)?;
        }
        for id in gone {
            self.files().clear_cover(id)?;
        }
        Ok(removed)
    }

    pub fn open_project(&self, id: i64) -> ProjectResult<ProjectSummary> {
        let _gate = lock(&self.gate);
        let mut db = self.database()?;
        let tx = db.connection_mut().transaction()?;
        let repo = ProjectRepository::new(&tx);
        require_project(&repo, id)?;
        repo.touch_opened(id, &now_text())?;
        let summary = repo
            .find_summary(id)?
            .ok_or_else(|| ProjectError::not_found(format!("project {id} does not exist")))?;
        tx.commit()?;
        Ok(summary)
    }

    pub fn cover_get(&self, id: i64) -> ProjectResult<Option<String>> {
        let db = self.database()?;
        require_project(&ProjectRepository::new(db.connection()), id)?;
        let cover = self.files().read_cover(id)?;
        Ok(cover.map(|(kind, bytes)| cover_data_url(kind, &bytes)))
    }

    pub fn cover_set(&self, id: i64, data_url: &str) -> ProjectResult<ProjectSummary> {
        let (kind, bytes) = parse_cover(data_url)?;
        let _gate = lock(&self.gate);
        let db = self.database()?;
        let repo = ProjectRepository::new(db.connection());
        let row = require_project(&repo, id)?;
        self.files().write_cover(id, kind, &bytes)?;
        repo.update(&row, &now_text())?;
        require_summary(&repo, id)
    }

    pub fn cover_clear(&self, id: i64) -> ProjectResult<ProjectSummary> {
        let _gate = lock(&self.gate);
        let db = self.database()?;
        let repo = ProjectRepository::new(db.connection());
        let row = require_project(&repo, id)?;
        self.files().clear_cover(id)?;
        repo.update(&row, &now_text())?;
        require_summary(&repo, id)
    }

    pub fn image_count(&self, id: i64) -> ProjectResult<u64> {
        let db = self.database()?;
        let summary = require_summary(&ProjectRepository::new(db.connection()), id)?;
        self.files().count_images(&summary.folder)
    }

    pub fn with_project<T, C>(
        &self,
        id: i64,
        job: impl FnOnce(&ProjectSummary, &Path) -> Result<T, Error<C>>,
    ) -> Result<T, Error<C>>
    where
        C: ErrorCode,
        Error<C>: From<ProjectError>,
    {
        let _gate = lock(&self.gate);
        let summary = require_summary(&ProjectRepository::new(self.database()?.connection()), id)?;
        job(&summary, &self.files().project_dir(&summary.folder))
    }

    fn database(&self) -> ProjectResult<Database> {
        Ok(Database::open_read_write(
            &self.dir.join(WORKSPACE_DB_FILE),
        )?)
    }

    fn files(&self) -> ProjectFiles {
        ProjectFiles::new(self.dir.clone())
    }
}

fn require_summary(repo: &ProjectRepository, id: i64) -> ProjectResult<ProjectSummary> {
    repo.find_summary(id)?
        .ok_or_else(|| ProjectError::not_found(format!("project {id} does not exist")))
}

fn require_project(repo: &ProjectRepository, id: i64) -> ProjectResult<ProjectRow> {
    repo.find_project(id)?
        .ok_or_else(|| ProjectError::not_found(format!("project {id} does not exist")))
}

fn source_lang(
    kind: Option<&str>,
    novel_lang: &str,
    requested: Option<&str>,
) -> ProjectResult<String> {
    if kind != Some("translation") {
        return Ok(novel_lang.to_string());
    }
    let target = requested
        .and_then(TranslationTarget::parse)
        .filter(|target| !target.as_str().eq_ignore_ascii_case(novel_lang))
        .ok_or_else(|| {
            ProjectError::invalid("a translation needs a target language other than the novel's")
        })?;
    Ok(target.as_str().to_string())
}
