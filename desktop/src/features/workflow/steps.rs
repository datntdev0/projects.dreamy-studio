pub mod audio;
pub mod beats;
pub mod images;
pub mod lookbook;
pub mod script;
pub mod timeline;
pub mod voices;

use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::models::WorkflowStep;
use crate::features::workflow::scheduler::StepCatalog;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::verify::plan::LayeredVerifier;
use crate::features::workflow::verify::validators::audio::AudioChecks;
use crate::features::workflow::verify::validators::beats::BeatsChecks;
use crate::features::workflow::verify::validators::images::ImagesChecks;
use crate::features::workflow::verify::validators::lookbook_description::DescriptionChecks;
use crate::features::workflow::verify::validators::lookbook_visual::VisualChecks;
use crate::features::workflow::verify::validators::script::ScriptChecks;
use crate::features::workflow::verify::validators::timeline::TimelineChecks;
use crate::features::workflow::verify::validators::voices::VoicesChecks;
use crate::mcp::sources::Sources;
use serde::de::DeserializeOwned;
use std::collections::BTreeSet;
use std::fmt::Display;
use std::path::PathBuf;
use std::sync::Arc;

const FEEDBACK_TITLE: &str = "## Problems found in the previous attempt (fix them)";

pub fn catalog() -> StepCatalog {
    let verifier = LayeredVerifier::default()
        .with(WorkflowStep::Script, Arc::new(ScriptChecks))
        .with(WorkflowStep::Voices, Arc::new(VoicesChecks))
        .with(WorkflowStep::Audio, Arc::new(AudioChecks))
        .with(
            WorkflowStep::LookbookDescription,
            Arc::new(DescriptionChecks),
        )
        .with(WorkflowStep::LookbookVisual, Arc::new(VisualChecks))
        .with(WorkflowStep::Beats, Arc::new(BeatsChecks))
        .with(WorkflowStep::Images, Arc::new(ImagesChecks))
        .with(WorkflowStep::Timeline, Arc::new(TimelineChecks));
    StepCatalog::new(Arc::new(verifier))
        .with(WorkflowStep::Script, Arc::new(script::ScriptStep))
        .with(WorkflowStep::Voices, Arc::new(voices::VoicesStep))
        .with(WorkflowStep::Audio, Arc::new(audio::AudioStep))
        .with(
            WorkflowStep::LookbookDescription,
            Arc::new(lookbook::description::DescriptionStep),
        )
        .with(
            WorkflowStep::LookbookVisual,
            Arc::new(lookbook::visual::VisualStep),
        )
        .with(WorkflowStep::Beats, Arc::new(beats::BeatsStep))
        .with(WorkflowStep::Images, Arc::new(images::ImagesStep))
        .with(WorkflowStep::Timeline, Arc::new(timeline::TimelineStep))
}

pub fn failure(error: impl Display) -> StepFailure {
    StepFailure::Failed(error.to_string())
}

pub fn project_dir(ctx: &StepContext) -> Result<PathBuf, StepFailure> {
    let projects = ctx.host.projects().map_err(failure)?;
    projects.project_dir(ctx.job.project_id).map_err(failure)
}

pub fn sources(ctx: &StepContext) -> Result<Sources, StepFailure> {
    ctx.host.sources().map_err(failure)
}

pub fn feedback_text(feedback: &[WorkflowIssue]) -> String {
    if feedback.is_empty() {
        return String::new();
    }
    let lines: Vec<String> = feedback.iter().map(issue_line).collect();
    format!("{FEEDBACK_TITLE}\n{}\n", lines.join("\n"))
}

pub fn feedback_targets(feedback: &[WorkflowIssue], prefix: &str) -> BTreeSet<String> {
    feedback
        .iter()
        .filter_map(|issue| issue.target.as_deref())
        .filter_map(|target| target.strip_prefix(prefix))
        .map(str::to_string)
        .collect()
}

pub fn reference_of<T: DeserializeOwned>(output: &StepOutput) -> Result<T, String> {
    serde_json::from_value(output.reference.clone()).map_err(|error| error.to_string())
}

fn issue_line(issue: &WorkflowIssue) -> String {
    match &issue.target {
        Some(target) => format!("- [{target}] {}", issue.message),
        None => format!("- {}", issue.message),
    }
}
