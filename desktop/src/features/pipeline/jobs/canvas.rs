use crate::features::browser::image::FlowImageRequest;
use crate::features::browser::image::FlowImageResult;
use crate::features::browser::models::BrowserError;
use crate::features::browser::models::BrowserErrorCode;
use crate::features::browser::service::BrowserSessionService;
use crate::features::canvas::files::CanvasFiles;
use crate::features::canvas::models::CanvasLink;
use crate::features::canvas::models::CanvasNode;
use crate::features::canvas::models::CanvasOutput;
use crate::features::canvas::models::CanvasOutputMeta;
use crate::features::canvas::models::CanvasRunParams;
use crate::features::canvas::service::CanvasWorkspace;
use crate::features::library::models::LibraryError;
use crate::features::library::service::LibraryService;
use crate::features::library::service::LibraryWorkspace;
use crate::features::pipeline::codex_image::CodexImageGenerator;
use crate::features::pipeline::codex_image::CodexImageRequest;
use crate::features::pipeline::codex_image::CodexImageResult;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::jobs::audio::pipeline_error;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineErrorCode;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::TaskRequest;
use crate::features::project::models::ProjectError;
use crate::features::project::service::ProjectService;
use crate::features::scripting::files::require_safe_id;
use crate::features::workspace::session::WorkspaceSession;
use chrono::Utc;
use std::collections::HashMap;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Condvar;
use std::sync::Mutex;
use std::sync::MutexGuard;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;
use std::time::Duration;

pub const KIND_CANVAS: &str = "canvas";
const SCOPE: &str = "canvas";
const ENGINE_KEY: &str = "engine";
const ENGINE_FLOW: &str = "google-flow";
const ENGINE_LOCAL: &str = "local";
const ENGINE_CHATGPT: &str = "chatgpt";
const CHATGPT_MODEL: &str = "gpt-image";
const GPT_ASPECT_KEY: &str = "gptAspect";
const DEFAULT_GPT_ASPECT: &str = "1:1";
const FLOW_MODEL_KEY: &str = "flowModel";
const DEFAULT_FLOW_MODEL: &str = "nb-2.1";
const ASPECT_KEY: &str = "aspect";
const DEFAULT_ASPECT: &str = "16:9";
const PROMPT_TEXT_KEY: &str = "text";
const IMAGE_ASSET_KEY: &str = "asset";
const PROMPT_SOURCE: &str = "prompt";
const IMAGE_SOURCE: &str = "image";
const PROMPT_SLOT: u32 = 1;
const IMAGE_SLOT: u32 = 2;
const NODE_T2I: &str = "t2i";
const NODE_PROMPT: &str = "prompttext";
const NODE_LIBRARY_IMAGE: &str = "libimage";
const INPUT_NODES: [&str; 5] = [
    NODE_PROMPT,
    NODE_LIBRARY_IMAGE,
    "note",
    "model",
    "character",
];
const FLOW_PROJECT_PREFIX: &str = "DreamyStudio - ";
const WAIT_POLL: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NodeState {
    Pending,
    Done,
    Failed,
}

#[derive(Default)]
struct RunTracker {
    states: Mutex<HashMap<String, (usize, NodeState)>>,
    changed: Condvar,
}

impl RunTracker {
    fn expect(&self, tasks: &[TaskRequest]) {
        let mut states = lock(&self.states);
        states.clear();
        for (index, task) in tasks.iter().enumerate() {
            states.insert(task.chapter_id.clone(), (index, NodeState::Pending));
        }
    }

    fn settle(&self, node_id: &str, state: NodeState) {
        if let Some(entry) = lock(&self.states).get_mut(node_id) {
            entry.1 = state;
        }
        self.changed.notify_all();
    }

    fn await_upstream(
        &self,
        waiter: &str,
        upstream: &CanvasNode,
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        let mut states = lock(&self.states);
        let Some(position) = states.get(waiter).map(|entry| entry.0) else {
            return Ok(());
        };
        loop {
            match states.get(&upstream.id) {
                Some((index, NodeState::Pending)) if *index < position => {}
                Some((_, NodeState::Failed)) => {
                    return Err(TaskOutcome::Failed(format!(
                        "Input node {} did not complete.",
                        label_of(upstream)
                    )));
                }
                _ => return Ok(()),
            }
            if cancel.load(Ordering::SeqCst) {
                return Err(TaskOutcome::Cancelled);
            }
            states = match self.changed.wait_timeout(states, WAIT_POLL) {
                Ok((guard, _)) => guard,
                Err(poisoned) => poisoned.into_inner().0,
            };
        }
    }
}

struct Settlement<'a> {
    tracker: &'a RunTracker,
    node_id: &'a str,
    state: NodeState,
}

impl Drop for Settlement<'_> {
    fn drop(&mut self) {
        self.tracker.settle(self.node_id, self.state);
    }
}

struct RunGraph {
    nodes: HashMap<String, CanvasNode>,
    links: Vec<CanvasLink>,
}

impl RunGraph {
    fn new(params: CanvasRunParams) -> Self {
        Self {
            nodes: params
                .nodes
                .into_iter()
                .map(|node| (node.id.clone(), node))
                .collect(),
            links: params.links,
        }
    }

    fn node(&self, node_id: &str) -> Result<&CanvasNode, String> {
        self.nodes
            .get(node_id)
            .ok_or_else(|| format!("node {node_id} is not part of this run"))
    }

    fn sources(&self, node_id: &str, slot: u32) -> Vec<&CanvasNode> {
        self.links
            .iter()
            .filter(|link| link.to.node == node_id && link.to.slot == slot)
            .filter_map(|link| self.nodes.get(&link.from.node))
            .collect()
    }
}

struct FlowSettings<'a> {
    model: &'a str,
    aspect: &'a str,
    prompt: String,
    images: Vec<PathBuf>,
}

pub struct CanvasJob {
    workspace_dir: PathBuf,
    project_id: i64,
    files: CanvasFiles,
    library: LibraryWorkspace,
    browser: Arc<BrowserSessionService>,
    codex: CodexImageGenerator,
    graph: RunGraph,
    tracker: RunTracker,
    flow_gate: Mutex<()>,
}

impl CanvasJob {
    fn execute(
        &self,
        node: &CanvasNode,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        if cancel.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
        if INPUT_NODES.contains(&node.kind.as_str()) {
            progress(100);
            return Ok(());
        }
        if node.kind != NODE_T2I {
            return Err(TaskOutcome::Failed(
                "This node type is not supported yet.".to_string(),
            ));
        }
        match text_value(node, ENGINE_KEY).unwrap_or(ENGINE_FLOW) {
            ENGINE_FLOW => self.generate_flow(node, log, progress, cancel),
            ENGINE_CHATGPT => self.generate_chatgpt(node, log, progress, cancel),
            ENGINE_LOCAL => Err(TaskOutcome::Failed(
                "Local image engine is not available yet.".to_string(),
            )),
            engine => Err(TaskOutcome::Failed(format!(
                "Image engine {engine} is not supported."
            ))),
        }
    }

    fn generate_flow(
        &self,
        node: &CanvasNode,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        let settings = FlowSettings {
            model: text_value(node, FLOW_MODEL_KEY).unwrap_or(DEFAULT_FLOW_MODEL),
            aspect: text_value(node, ASPECT_KEY).unwrap_or(DEFAULT_ASPECT),
            prompt: self.prompt_of(node)?,
            images: self.images_of(node, cancel)?,
        };
        let _gate = lock(&self.flow_gate);
        if cancel.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
        let generated_at = Utc::now().timestamp_millis();
        let request = FlowImageRequest {
            project_name: format!("{FLOW_PROJECT_PREFIX}{}", self.project_id),
            flow_project_id: self.files.read_flow_project().map_err(project_failure)?,
            model: settings.model.to_string(),
            aspect: settings.aspect.to_string(),
            prompt: settings.prompt,
            images: settings.images,
            out: self
                .files
                .output_path(&node.id, generated_at)
                .map_err(project_failure)?,
        };
        log.line(&format!(
            "generating image on Google Flow with {} at {} and {} reference images",
            request.model,
            request.aspect,
            request.images.len()
        ));
        let result = self
            .browser
            .generate_image(&request, progress, cancel)
            .map_err(browser_failure)?;
        self.remember_flow_project(&request, &result)?;
        self.publish(
            node,
            &output_of(&request, result, generated_at),
            log,
            progress,
        )
    }

    fn generate_chatgpt(
        &self,
        node: &CanvasNode,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        let aspect = text_value(node, GPT_ASPECT_KEY).unwrap_or(DEFAULT_GPT_ASPECT);
        let prompt = self.prompt_of(node)?;
        let images = self.images_of(node, cancel)?;
        let generated_at = Utc::now().timestamp_millis();
        let request = CodexImageRequest {
            prompt,
            aspect: aspect.to_string(),
            images,
            out: self
                .files
                .output_path(&node.id, generated_at)
                .map_err(project_failure)?,
        };
        log.line(&format!(
            "generating image on ChatGPT through Codex CLI at {} and {} reference images",
            request.aspect,
            request.images.len()
        ));
        let result = self.codex.generate(&request, progress, cancel)?;
        log.line(&format!(
            "Codex thread {} replied: {}",
            result.thread_id, result.message
        ));
        self.publish(
            node,
            &chatgpt_output_of(&request, result, generated_at),
            log,
            progress,
        )
    }

    fn publish(
        &self,
        node: &CanvasNode,
        output: &CanvasOutput,
        log: &TaskLog,
        progress: &dyn Fn(u8),
    ) -> Result<(), TaskOutcome> {
        self.files
            .write_latest(&node.id, output)
            .map_err(project_failure)?;
        log.line(&format!("saved {}", output.image));
        progress(100);
        Ok(())
    }

    fn remember_flow_project(
        &self,
        request: &FlowImageRequest,
        result: &FlowImageResult,
    ) -> Result<(), TaskOutcome> {
        if request.flow_project_id.as_deref() == Some(result.flow_project_id.as_str()) {
            return Ok(());
        }
        self.files
            .write_flow_project(&result.flow_project_id)
            .map_err(project_failure)
    }

    fn prompt_of(&self, node: &CanvasNode) -> Result<String, TaskOutcome> {
        let source = self
            .graph
            .sources(&node.id, PROMPT_SLOT)
            .into_iter()
            .next()
            .ok_or_else(|| failure("Prompt input is not connected."))?;
        if source.kind != NODE_PROMPT {
            return Err(failure("Prompt input must come from a prompt node."));
        }
        let value = text_value(source, PROMPT_TEXT_KEY).unwrap_or_default();
        let text = match resource_id(value, PROMPT_SOURCE) {
            Some(id) => self.library.prompt_get(id).map_err(library_failure)?.text,
            None => value.to_string(),
        };
        let text = text.trim();
        if text.is_empty() {
            return Err(failure("Prompt is empty."));
        }
        Ok(text.to_string())
    }

    fn images_of(
        &self,
        node: &CanvasNode,
        cancel: &AtomicBool,
    ) -> Result<Vec<PathBuf>, TaskOutcome> {
        self.graph
            .sources(&node.id, IMAGE_SLOT)
            .into_iter()
            .map(|source| self.image_of(node, source, cancel))
            .collect()
    }

    fn image_of(
        &self,
        node: &CanvasNode,
        source: &CanvasNode,
        cancel: &AtomicBool,
    ) -> Result<PathBuf, TaskOutcome> {
        let path = match source.kind.as_str() {
            NODE_LIBRARY_IMAGE => self.library_image(source)?,
            NODE_T2I => self.generated_image(node, source, cancel)?,
            _ => {
                return Err(TaskOutcome::Failed(format!(
                    "Images from {} are not supported yet.",
                    label_of(source)
                )));
            }
        };
        if !path.is_file() {
            return Err(TaskOutcome::Failed(format!(
                "Input image {} is missing.",
                path.display()
            )));
        }
        Ok(path)
    }

    fn library_image(&self, source: &CanvasNode) -> Result<PathBuf, TaskOutcome> {
        let id = text_value(source, IMAGE_ASSET_KEY)
            .and_then(|value| resource_id(value, IMAGE_SOURCE))
            .ok_or_else(|| {
                TaskOutcome::Failed(format!("{} has no library image.", label_of(source)))
            })?;
        self.library.image_path(id).map_err(library_failure)
    }

    fn generated_image(
        &self,
        node: &CanvasNode,
        source: &CanvasNode,
        cancel: &AtomicBool,
    ) -> Result<PathBuf, TaskOutcome> {
        self.tracker.await_upstream(&node.id, source, cancel)?;
        self.files
            .read_latest(&source.id)
            .map_err(project_failure)?
            .map(|output| PathBuf::from(output.image))
            .ok_or_else(|| {
                TaskOutcome::Failed(format!("Input node {} has no image yet.", label_of(source)))
            })
    }
}

impl PipelineJob for CanvasJob {
    fn kind(&self) -> &'static str {
        KIND_CANVAS
    }

    fn owner(&self) -> JobOwner {
        JobOwner::Project(self.project_id)
    }

    fn scope(&self) -> String {
        SCOPE.to_string()
    }

    fn dir(&self) -> &Path {
        &self.workspace_dir
    }

    fn validate(&self, tasks: &[TaskRequest]) -> PipelineResult<()> {
        for task in tasks {
            require_safe_id("node", &task.chapter_id).map_err(pipeline_error)?;
            self.graph
                .node(&task.chapter_id)
                .map_err(PipelineError::invalid)?;
        }
        self.tracker.expect(tasks);
        Ok(())
    }

    fn prepare(&self) -> Result<(), String> {
        self.files
            .prune_outputs(self.graph.nodes.keys().map(String::as_str))
            .map_err(|error| error.to_string())
    }

    fn run(
        &self,
        task: &PipelineTask,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<(), TaskOutcome> {
        let mut settlement = Settlement {
            tracker: &self.tracker,
            node_id: &task.chapter_id,
            state: NodeState::Failed,
        };
        let node = self
            .graph
            .node(&task.chapter_id)
            .map_err(TaskOutcome::Failed)?;
        log.line(&format!("running {} node {}", node.kind, label_of(node)));
        let outcome = self.execute(node, log, progress, cancel);
        if outcome.is_ok() {
            settlement.state = NodeState::Done;
        }
        outcome
    }
}

pub struct CanvasJobFactory {
    projects: ProjectService,
    library: LibraryService,
    browser: Arc<BrowserSessionService>,
    codex: CodexImageGenerator,
}

impl CanvasJobFactory {
    pub fn new(
        projects: ProjectService,
        library: LibraryService,
        browser: Arc<BrowserSessionService>,
        codex: CodexImageGenerator,
    ) -> Self {
        Self {
            projects,
            library,
            browser,
            codex,
        }
    }
}

impl JobFactory for CanvasJobFactory {
    fn kind(&self) -> &'static str {
        KIND_CANVAS
    }

    fn create(
        &self,
        session: &WorkspaceSession,
        owner: JobOwner,
        params: &serde_json::Value,
    ) -> PipelineResult<Box<dyn PipelineJob>> {
        let project_id = owner.require_project()?;
        let canvas = CanvasWorkspace::new(self.projects.open(session).map_err(pipeline_error)?);
        let project_dir = canvas.project_dir(project_id).map_err(pipeline_error)?;
        let library = self
            .library
            .open(session)
            .map_err(|error| PipelineError::new(PipelineErrorCode::NoWorkspace, error.detail))?;
        Ok(Box::new(CanvasJob {
            workspace_dir: canvas.dir().to_path_buf(),
            project_id,
            files: CanvasFiles::new(&project_dir),
            library,
            browser: self.browser.clone(),
            codex: self.codex.clone(),
            graph: RunGraph::new(run_params_of(params)?),
            tracker: RunTracker::default(),
            flow_gate: Mutex::new(()),
        }))
    }
}

fn run_params_of(params: &serde_json::Value) -> PipelineResult<CanvasRunParams> {
    serde_json::from_value(params.clone())
        .map_err(|error| PipelineError::invalid(format!("canvas run is malformed: {error}")))
}

fn output_of(
    request: &FlowImageRequest,
    result: FlowImageResult,
    generated_at: i64,
) -> CanvasOutput {
    CanvasOutput {
        image: request.out.to_string_lossy().into_owned(),
        width: result.width,
        height: result.height,
        meta: CanvasOutputMeta {
            engine: ENGINE_FLOW.to_string(),
            model: request.model.clone(),
            aspect: request.aspect.clone(),
            prompt: request.prompt.clone(),
            remote_prompt: result.prompt,
            flow_project_id: result.flow_project_id,
            media_id: result.media_id,
            remote_url: result.remote_url,
            generated_at,
        },
    }
}

fn chatgpt_output_of(
    request: &CodexImageRequest,
    result: CodexImageResult,
    generated_at: i64,
) -> CanvasOutput {
    CanvasOutput {
        image: request.out.to_string_lossy().into_owned(),
        width: result.width,
        height: result.height,
        meta: CanvasOutputMeta {
            engine: ENGINE_CHATGPT.to_string(),
            model: CHATGPT_MODEL.to_string(),
            aspect: request.aspect.clone(),
            prompt: request.prompt.clone(),
            remote_prompt: String::new(),
            flow_project_id: String::new(),
            media_id: result.thread_id,
            remote_url: String::new(),
            generated_at,
        },
    }
}

fn text_value<'a>(node: &'a CanvasNode, key: &str) -> Option<&'a str> {
    node.values.get(key).and_then(serde_json::Value::as_str)
}

fn resource_id(value: &str, source: &str) -> Option<i64> {
    value
        .strip_prefix(source)?
        .strip_prefix(':')?
        .parse::<i64>()
        .ok()
}

fn label_of(node: &CanvasNode) -> &str {
    let title = node.title.trim();
    if title.is_empty() { &node.id } else { title }
}

fn failure(message: &str) -> TaskOutcome {
    TaskOutcome::Failed(message.to_string())
}

fn browser_failure(error: BrowserError) -> TaskOutcome {
    match error.code {
        BrowserErrorCode::Cancelled => TaskOutcome::Cancelled,
        _ => TaskOutcome::Failed(error.message),
    }
}

fn project_failure(error: ProjectError) -> TaskOutcome {
    TaskOutcome::Failed(error.detail)
}

fn library_failure(error: LibraryError) -> TaskOutcome {
    TaskOutcome::Failed(error.detail)
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    match mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}
