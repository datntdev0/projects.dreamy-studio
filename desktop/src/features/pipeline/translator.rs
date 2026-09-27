use crate::features::novel::translation::models::DictEntry;
use crate::features::novel::translation::service::TranslatedRun;
use crate::features::pipeline::log::TaskLog;
use std::sync::atomic::AtomicBool;

#[derive(Debug, Clone)]
pub struct TranslateJob {
    pub target: String,
    pub passage: Option<usize>,
    pub title: String,
    pub paragraphs: Vec<String>,
    pub guidelines: String,
    pub dict: Vec<DictEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TranslateError {
    Cancelled,
    Failed(String),
}

pub trait Translator: Send + Sync {
    fn translate(
        &self,
        job: &TranslateJob,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<TranslatedRun, TranslateError>;
}
