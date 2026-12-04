use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::novel::service::NovelService;
use crate::features::novel::translation::service::TranslationService;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::mcp::contract::SourceProvider;
use crate::mcp::grants::Grant;
use crate::mcp::sources::ProjectDetails;
use crate::mcp::sources::Sources;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;

const WORKSPACE_CLOSED: &str = "workspace is no longer open";

pub struct SourceServices<'a> {
    pub novels: &'a NovelService,
    pub knowledge: &'a KnowledgeService,
    pub translation: &'a TranslationService,
    pub projects: &'a ProjectService,
}

pub struct AppSourceProvider<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> SourceProvider for AppSourceProvider<R> {
    fn open(&self, grant: &Grant) -> Result<Sources, String> {
        let novels = self.0.state::<NovelService>();
        let knowledge = self.0.state::<KnowledgeService>();
        let translation = self.0.state::<TranslationService>();
        let projects = self.0.state::<ProjectService>();
        let session = self.0.state::<WorkspaceSession>();
        let services = SourceServices {
            novels: &novels,
            knowledge: &knowledge,
            translation: &translation,
            projects: &projects,
        };
        open_sources(&services, &session, grant)
    }
}

pub fn open_sources(
    services: &SourceServices,
    session: &WorkspaceSession,
    grant: &Grant,
) -> Result<Sources, String> {
    if !session.is_current(&grant.workspace) {
        return Err(WORKSPACE_CLOSED.to_string());
    }
    build_sources(services, session)
}

pub fn build_sources(
    services: &SourceServices,
    session: &WorkspaceSession,
) -> Result<Sources, String> {
    let novels = services
        .novels
        .open(session)
        .map_err(|error| error.to_string())?;
    let knowledge = services
        .knowledge
        .open(session)
        .map_err(|error| error.to_string())?;
    let translation = services
        .translation
        .open(session)
        .map_err(|error| error.to_string())?;
    let projects = services
        .projects
        .open(session)
        .map_err(|error| error.to_string())?;
    Ok(Sources {
        novels: Box::new(novels),
        knowledge: Box::new(knowledge),
        translation: Box::new(translation),
        details: Box::new(ProjectDetails::new(projects.clone())),
        projects: Box::new(projects),
    })
}
