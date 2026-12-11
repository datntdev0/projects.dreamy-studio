use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::steps::script::saved_unit;
use crate::features::workflow::steps::voices::audiobook_files;
use crate::features::workflow::steps::voices::book_of;
use crate::features::workflow::steps::voices::in_library;
use crate::features::workflow::steps::voices::unit_speakers;
use crate::features::workflow::steps::voices::voice_of;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::validators::script::checked;

pub struct VoicesChecks;

impl StepChecks for VoicesChecks {
    fn code(&self, ctx: &StepContext, _output: &StepOutput) -> WorkflowCheck {
        checked(voice_issues(ctx))
    }
}

fn voice_issues(ctx: &StepContext) -> Result<Vec<WorkflowIssue>, String> {
    let sources = ctx.host.sources()?;
    let saved = saved_unit(&sources, ctx.job.project_id, &ctx.job.chapter().id)?;
    let book = book_of(&audiobook_files(ctx)?)?;
    let library = ctx.host.voices()?;
    let issues = unit_speakers(&saved.unit)
        .into_iter()
        .filter_map(|speaker| match voice_of(&book.voices, &speaker) {
            None => Some(speaker_issue(
                "missing_voice",
                &speaker,
                "chưa được gán giọng",
            )),
            Some(id) if !in_library(&library, id) => Some(speaker_issue(
                "unknown_voice",
                &speaker,
                "dùng giọng không còn trong thư viện",
            )),
            Some(_) => None,
        })
        .collect();
    Ok(issues)
}

fn speaker_issue(code: &str, speaker: &str, problem: &str) -> WorkflowIssue {
    WorkflowIssue::new(
        code,
        format!("Nhân vật {speaker} {problem}"),
        Some(format!("speaker:{speaker}")),
    )
}
