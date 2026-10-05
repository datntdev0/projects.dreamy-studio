use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowStep;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::Verifier;
use crate::features::workflow::verify::reviewer::review;
use crate::features::workflow::verify::vision::inspect;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

pub struct ReviewRequest {
    pub purpose: &'static str,
    pub prompt: String,
}

pub struct VisionBatch {
    pub prompt: String,
    pub images: Vec<PathBuf>,
}

pub struct VisionRequest {
    pub purpose: &'static str,
    pub batches: Vec<VisionBatch>,
}

pub trait StepChecks: Send + Sync {
    fn code(&self, ctx: &StepContext, output: &StepOutput) -> WorkflowCheck;

    fn review(&self, _ctx: &StepContext, _output: &StepOutput) -> Option<ReviewRequest> {
        None
    }

    fn vision(&self, _ctx: &StepContext, _output: &StepOutput) -> Option<VisionRequest> {
        None
    }

    fn label(&self, _ctx: &StepContext, _output: &StepOutput, _results: &mut [WorkflowCheck]) {}
}

#[derive(Default)]
pub struct LayeredVerifier {
    checks: HashMap<WorkflowStep, Arc<dyn StepChecks>>,
}

impl LayeredVerifier {
    pub fn with(mut self, step: WorkflowStep, checks: Arc<dyn StepChecks>) -> Self {
        self.checks.insert(step, checks);
        self
    }
}

impl Verifier for LayeredVerifier {
    fn verify(&self, ctx: &StepContext, output: &StepOutput) -> Vec<WorkflowCheck> {
        let Some(checks) = self.checks.get(&ctx.job.step) else {
            return Vec::new();
        };
        let mut results = layered(checks.as_ref(), ctx, output);
        checks.label(ctx, output, &mut results);
        results
    }
}

fn layered(checks: &dyn StepChecks, ctx: &StepContext, output: &StepOutput) -> Vec<WorkflowCheck> {
    let mut results = vec![checks.code(ctx, output)];
    if !results[0].pass {
        return results;
    }
    if let Some(request) = checks.review(ctx, output) {
        let check = review(ctx, &request);
        let passed = check.pass;
        results.push(check);
        if !passed {
            return results;
        }
    }
    if let Some(request) = checks.vision(ctx, output) {
        results.extend(inspect(ctx, &request));
    }
    results
}
