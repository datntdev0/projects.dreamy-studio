use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;

use crate::features::novel::translation::service::TranslatedRun;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::translator::TranslateError;
use crate::features::pipeline::translator::TranslateJob;
use crate::features::pipeline::translator::Translator;

pub enum Script {
    Failure(String),
    Honouring,
    Prefixing,
    TooManyParagraphs,
}

pub struct ScriptedTranslator {
    jobs: Mutex<Vec<TranslateJob>>,
    script: Script,
}

impl ScriptedTranslator {
    pub fn new(script: Script) -> Arc<Self> {
        Arc::new(Self {
            jobs: Mutex::new(Vec::new()),
            script,
        })
    }

    pub fn jobs(&self) -> Vec<TranslateJob> {
        self.jobs.lock().unwrap().clone()
    }
}

impl Translator for ScriptedTranslator {
    fn translate(
        &self,
        job: &TranslateJob,
        _log: &TaskLog,
        _progress: &dyn Fn(u8),
        _cancel: &AtomicBool,
    ) -> Result<TranslatedRun, TranslateError> {
        self.jobs.lock().unwrap().push(job.clone());
        match &self.script {
            Script::Failure(reason) => Err(TranslateError::Failed(reason.clone())),
            Script::Honouring => Ok(run_of(job, honouring_text)),
            Script::Prefixing => Ok(run_of(job, prefixed_text)),
            Script::TooManyParagraphs => {
                let mut run = run_of(job, prefixed_text);
                run.paragraphs.push(prefixed_text(job, "extra"));
                Ok(run)
            }
        }
    }
}

fn honouring_text(job: &TranslateJob, original: &str) -> String {
    let lowered = original.to_lowercase();
    let destinations: Vec<&str> = job
        .dict
        .iter()
        .filter(|entry| lowered.contains(&entry.src.to_lowercase()))
        .map(|entry| entry.dst.as_str())
        .collect();
    format!(
        "{} {}",
        prefixed_text(job, original),
        destinations.join(" ")
    )
    .trim()
    .to_string()
}

fn prefixed_text(job: &TranslateJob, text: &str) -> String {
    format!("[{}] {text}", job.target)
}

fn run_of(job: &TranslateJob, text: fn(&TranslateJob, &str) -> String) -> TranslatedRun {
    TranslatedRun {
        title: prefixed_text(job, &job.title),
        paragraphs: job
            .paragraphs
            .iter()
            .map(|paragraph| text(job, paragraph))
            .collect(),
    }
}
