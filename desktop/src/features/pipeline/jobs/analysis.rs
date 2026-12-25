use crate::features::novel::knowledge::models::AnalysisEntity;
use crate::features::novel::knowledge::models::AnalysisFact;
use crate::features::novel::knowledge::models::ChapterAnalysis;
use crate::features::novel::knowledge::models::ChapterDraft;
use crate::features::novel::knowledge::models::KnowledgeError;
use crate::features::novel::knowledge::models::KnowledgeErrorCode;
use crate::features::novel::knowledge::models::KnowledgeLang;
use crate::features::novel::knowledge::service::KnowledgeService;
use crate::features::novel::knowledge::service::KnowledgeWorkspace;
use crate::features::novel::knowledge::text::ChapterText;
use crate::features::novel::repository::NovelRepository;
use crate::features::novel::translation::dictionary::DictionaryFiles;
use crate::features::novel::translation::dictionary::appears_in;
use crate::features::novel::translation::dictionary::lowercase_all;
use crate::features::novel::translation::models::DictTerm;
use crate::features::pipeline::analyzer::AnalyzeError;
use crate::features::pipeline::analyzer::Analyzer;
use crate::features::pipeline::analyzer::CandidateChapter;
use crate::features::pipeline::analyzer::CandidateJob;
use crate::features::pipeline::analyzer::DictionaryName;
use crate::features::pipeline::analyzer::FactsJob;
use crate::features::pipeline::job::JobFactory;
use crate::features::pipeline::job::PipelineJob;
use crate::features::pipeline::job::TaskOutcome;
use crate::features::pipeline::log::TaskLog;
use crate::features::pipeline::models::JobOwner;
use crate::features::pipeline::models::PipelineError;
use crate::features::pipeline::models::PipelineErrorCode;
use crate::features::pipeline::models::PipelineResult;
use crate::features::pipeline::models::PipelineSchedule;
use crate::features::pipeline::models::PipelineTask;
use crate::features::pipeline::models::TaskRequest;
use crate::features::pipeline::subtask::SubtaskOutcome;
use crate::features::pipeline::subtask::Subtasks;
use crate::features::pipeline::subtask::any_cancelled;
use crate::features::pipeline::subtask::failures;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::features::workspace::session::WorkspaceSession;
use crate::infra::storage::database::Database;
use std::collections::HashSet;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

pub const KIND_ANALYSIS: &str = "analysis";
const MAX_BATCH_SIZE: usize = 10;
const KNOWN_LIMIT: usize = 200;
const CANDIDATES_DONE: u8 = 50;

struct ChapterWork {
    id: String,
    chapter: CandidateChapter,
    draft: ChapterDraft,
}

#[derive(Clone, Copy)]
struct Saved {
    entities: usize,
    facts: usize,
}

pub struct AnalysisJob {
    workspace: KnowledgeWorkspace,
    novel_id: i64,
    lang: KnowledgeLang,
    analyzer: Arc<dyn Analyzer>,
}

impl AnalysisJob {
    pub fn new(
        workspace: KnowledgeWorkspace,
        novel_id: i64,
        lang: KnowledgeLang,
        analyzer: Arc<dyn Analyzer>,
    ) -> Self {
        Self {
            workspace,
            novel_id,
            lang,
            analyzer,
        }
    }

    fn database(&self) -> PipelineResult<Database> {
        Ok(Database::open_read_write(
            &self.workspace.dir().join(WORKSPACE_DB_FILE),
        )?)
    }

    fn text_of(&self, chapter_id: &str) -> Result<Option<Vec<String>>, KnowledgeError> {
        ChapterText::load(self.workspace.dir(), self.novel_id, self.lang, chapter_id)
    }

    fn chapter(&self, chapter_id: &str) -> Result<CandidateChapter, TaskOutcome> {
        let db = self.database().map_err(failed)?;
        let chapter = NovelRepository::new(db.connection())
            .find_chapter(self.novel_id, chapter_id)
            .map_err(|error| TaskOutcome::Failed(error.to_string()))?
            .ok_or_else(|| TaskOutcome::Failed(format!("chapter {chapter_id} does not exist")))?;
        let paragraphs = self
            .text_of(chapter_id)
            .map_err(|error| TaskOutcome::Failed(error.detail))?
            .ok_or_else(|| TaskOutcome::Failed(format!("chapter {chapter_id} has no text")))?;
        Ok(CandidateChapter {
            seq: chapter.seq,
            title: chapter.title,
            paragraphs,
        })
    }

    fn missing_text(&self, seqs: &[i64]) -> PipelineError {
        let list: Vec<String> = seqs.iter().map(i64::to_string).collect();
        PipelineError::invalid(format!(
            "no {} text for chapters {}",
            self.lang.as_str(),
            list.join(", ")
        ))
    }

    fn validate_chapters(&self, chapter_ids: &[&str]) -> PipelineResult<()> {
        let db = self.database()?;
        let repo = NovelRepository::new(db.connection());
        let mut missing = Vec::new();
        for chapter_id in chapter_ids {
            let chapter = repo
                .find_chapter(self.novel_id, chapter_id)?
                .ok_or_else(|| {
                    PipelineError::not_found(format!(
                        "chapter {chapter_id} does not exist in novel {}",
                        self.novel_id
                    ))
                })?;
            let text = self.text_of(chapter_id).map_err(pipeline_error)?;
            if text.is_none_or(|paragraphs| paragraphs.is_empty()) {
                missing.push(chapter.seq);
            }
        }
        if missing.is_empty() {
            return Ok(());
        }
        missing.sort_unstable();
        Err(self.missing_text(&missing))
    }

    fn dictionary_names(
        &self,
        chapters: &[CandidateChapter],
    ) -> Result<Vec<DictionaryName>, TaskOutcome> {
        let texts: Vec<&str> = chapters
            .iter()
            .flat_map(|chapter| &chapter.paragraphs)
            .map(String::as_str)
            .collect();
        let texts = lowercase_all(&texts);
        let terms = DictionaryFiles::new(self.workspace.dir().to_path_buf())
            .terms(self.novel_id)
            .map_err(|error| TaskOutcome::Failed(error.detail))?;
        Ok(terms
            .into_iter()
            .filter(|term| !term.excluded)
            .filter_map(|term| name_in(term, self.lang))
            .filter(|item| appears_in(&texts, &item.name))
            .collect())
    }

    fn find_candidates(
        &self,
        chapters: &[CandidateChapter],
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<Vec<ChapterDraft>, TaskOutcome> {
        let first_seq = chapters
            .iter()
            .map(|chapter| chapter.seq)
            .min()
            .unwrap_or(0);
        let known = self
            .workspace
            .known_entities(self.novel_id, self.lang, first_seq, KNOWN_LIMIT)
            .map_err(|error| TaskOutcome::Failed(error.detail))?;
        let names = self.dictionary_names(chapters)?;
        log.line(&format!(
            "finding candidates for {} chapters (seq {}), {} known entities from earlier chapters, {} dictionary names, language {}",
            chapters.len(),
            seqs_of(chapters),
            known.len(),
            names.len(),
            self.lang.as_str()
        ));
        let job = CandidateJob {
            lang: self.lang.as_str().to_string(),
            chapters: chapters.to_vec(),
            known,
            names,
        };
        let found = self
            .analyzer
            .candidates(
                &job,
                log,
                &|value| progress(candidates_progress(value)),
                cancel,
            )
            .map_err(outcome_of)?;
        log.line(&format!(
            "candidates found: {}",
            found
                .iter()
                .map(|draft| draft.entities.len().to_string())
                .collect::<Vec<_>>()
                .join(" + ")
        ));
        Ok(found)
    }

    fn batch_of(
        &self,
        chapter_ids: Vec<String>,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<Vec<(String, ChapterWork)>, TaskOutcome> {
        let chapters = chapter_ids
            .iter()
            .map(|id| self.chapter(id))
            .collect::<Result<Vec<_>, _>>()?;
        let mut drafts = self
            .find_candidates(&chapters, log, progress, cancel)?
            .into_iter();
        let mut items = Vec::with_capacity(chapters.len());
        for (id, chapter) in chapter_ids.into_iter().zip(chapters) {
            let draft = drafts.next().unwrap_or_default();
            items.push((id.clone(), ChapterWork { id, chapter, draft }));
        }
        Ok(items)
    }

    fn find_facts(
        &self,
        chapter: &CandidateChapter,
        entities: Vec<AnalysisEntity>,
        log: &TaskLog,
        cancel: &AtomicBool,
    ) -> Result<Vec<AnalysisFact>, TaskOutcome> {
        log.line(&format!(
            "finding facts of chapter {} \"{}\": {} paragraphs, {} entities",
            chapter.seq,
            chapter.title,
            chapter.paragraphs.len(),
            entities.len()
        ));
        let job = FactsJob {
            lang: self.lang.as_str().to_string(),
            title: chapter.title.clone(),
            paragraphs: chapter.paragraphs.clone(),
            entities,
        };
        self.analyzer
            .facts(&job, log, &ignore_progress, cancel)
            .map_err(outcome_of)
    }

    fn analyze_chapter(
        &self,
        work: &ChapterWork,
        log: &TaskLog,
        cancel: &AtomicBool,
    ) -> Result<Saved, TaskOutcome> {
        let entities = work.draft.entities.clone();
        let mut facts = work.draft.facts.clone();
        log.line(&format!(
            "chapter {}: {} entities and {} persona_of links found",
            work.chapter.seq,
            entities.len(),
            facts.len()
        ));
        if !entities.is_empty() {
            for fact in self.find_facts(&work.chapter, entities.clone(), log, cancel)? {
                facts.push(AnalysisFact {
                    id: format!("F{}", facts.len() + 1),
                    ..fact
                });
            }
        }
        if cancel.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
        let saved = Saved {
            entities: entities.len(),
            facts: facts.len(),
        };
        let analysis = ChapterAnalysis {
            entities,
            facts,
            ..ChapterAnalysis::default()
        };
        self.workspace
            .save_analysis(self.novel_id, self.lang, &work.id, analysis)
            .map_err(|error| TaskOutcome::Failed(error.detail))?;
        log.line(&format!(
            "saved {} entities and {} facts to the {} analysis of chapter {}",
            saved.entities,
            saved.facts,
            self.lang.as_str(),
            work.chapter.seq
        ));
        Ok(saved)
    }
}

impl PipelineJob for AnalysisJob {
    fn kind(&self) -> &'static str {
        KIND_ANALYSIS
    }

    fn owner(&self) -> JobOwner {
        JobOwner::Novel(self.novel_id)
    }

    fn scope(&self) -> String {
        self.lang.as_str().to_string()
    }

    fn dir(&self) -> &Path {
        self.workspace.dir()
    }

    fn validate(&self, tasks: &[TaskRequest]) -> PipelineResult<()> {
        if tasks.iter().any(|task| task.passage.is_some()) {
            return Err(PipelineError::invalid("analysis runs on whole chapters"));
        }
        if let Some(task) = tasks.iter().find(|task| task.subtasks.is_empty()) {
            return Err(PipelineError::invalid(format!(
                "analysis batch {} has no chapters",
                task.chapter_id
            )));
        }
        if tasks
            .iter()
            .any(|task| task.subtasks.len() > MAX_BATCH_SIZE)
        {
            return Err(PipelineError::invalid(format!(
                "an analysis batch holds at most {MAX_BATCH_SIZE} chapters"
            )));
        }
        let mut seen = HashSet::new();
        let mut chapter_ids = Vec::new();
        for subtask in tasks.iter().flat_map(|task| &task.subtasks) {
            if !seen.insert(subtask.id.as_str()) {
                return Err(PipelineError::invalid(format!(
                    "chapter {} is in more than one analysis batch",
                    subtask.id
                )));
            }
            chapter_ids.push(subtask.id.as_str());
        }
        self.validate_chapters(&chapter_ids)
    }

    fn schedule(&self) -> PipelineSchedule {
        PipelineSchedule::SEQUENTIAL_STEPS_CONCURRENT_SUBTASKS
    }

    fn prepare(&self) -> Result<(), String> {
        Ok(())
    }

    fn run(
        &self,
        task: &PipelineTask,
        log: &TaskLog,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
        subtasks: &Subtasks,
    ) -> Result<(), TaskOutcome> {
        let items = self.batch_of(chapter_ids_of(task), log, progress, cancel)?;
        if cancel.load(Ordering::SeqCst) {
            return Err(TaskOutcome::Cancelled);
        }
        progress(CANDIDATES_DONE);
        let outcomes = subtasks.run(
            &items,
            |work| self.analyze_chapter(work, log, cancel),
            &|done, total| progress(chapters_progress(done, total)),
        );
        conclude(log, &outcomes)
    }
}

pub struct AnalysisJobFactory {
    knowledge: KnowledgeService,
    analyzer: Arc<dyn Analyzer>,
}

impl AnalysisJobFactory {
    pub fn new(knowledge: KnowledgeService, analyzer: Arc<dyn Analyzer>) -> Self {
        Self {
            knowledge,
            analyzer,
        }
    }
}

impl JobFactory for AnalysisJobFactory {
    fn kind(&self) -> &'static str {
        KIND_ANALYSIS
    }

    fn create(
        &self,
        session: &WorkspaceSession,
        owner: JobOwner,
        params: &serde_json::Value,
    ) -> PipelineResult<Box<dyn PipelineJob>> {
        let novel_id = owner.require_novel()?;
        let workspace = self.knowledge.open(session).map_err(pipeline_error)?;
        let raw = params
            .get("lang")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| PipelineError::invalid("lang is required"))?;
        let lang = KnowledgeLang::parse(raw)
            .ok_or_else(|| PipelineError::invalid(format!("unsupported lang '{raw}'")))?;
        let job = AnalysisJob::new(workspace, novel_id, lang, self.analyzer.clone());
        if NovelRepository::new(job.database()?.connection())
            .find_novel(novel_id)?
            .is_none()
        {
            return Err(PipelineError::not_found(format!(
                "novel {novel_id} does not exist"
            )));
        }
        Ok(Box::new(job))
    }
}

fn name_in(term: DictTerm, lang: KnowledgeLang) -> Option<DictionaryName> {
    let (name, note) = match lang {
        KnowledgeLang::Src => {
            let note = term
                .translations
                .into_values()
                .map(|translation| translation.note)
                .find(|note| !note.is_empty())
                .unwrap_or_default();
            (term.src, note)
        }
        KnowledgeLang::Vi | KnowledgeLang::En => {
            let translation = term.translations.get(lang.as_str())?;
            (translation.dst.clone(), String::new())
        }
    };
    Some(DictionaryName {
        kind: term.kind,
        name,
        note,
    })
}

fn chapter_ids_of(task: &PipelineTask) -> Vec<String> {
    let ids = task.subtask_ids();
    if ids.is_empty() {
        vec![task.chapter_id.clone()]
    } else {
        ids
    }
}

fn seqs_of(chapters: &[CandidateChapter]) -> String {
    chapters
        .iter()
        .map(|chapter| chapter.seq.to_string())
        .collect::<Vec<_>>()
        .join(", ")
}

fn candidates_progress(value: u8) -> u8 {
    let share = u16::from(value) * u16::from(CANDIDATES_DONE) / 100;
    u8::try_from(share).unwrap_or(CANDIDATES_DONE)
}

fn chapters_progress(done: usize, total: usize) -> u8 {
    let span = usize::from(100 - CANDIDATES_DONE);
    let share = span * done / total.max(1);
    CANDIDATES_DONE + u8::try_from(share).unwrap_or(100 - CANDIDATES_DONE)
}

fn conclude(log: &TaskLog, outcomes: &[SubtaskOutcome<Saved>]) -> Result<(), TaskOutcome> {
    let saved: Vec<Saved> = outcomes
        .iter()
        .filter_map(|outcome| outcome.result.as_ref().ok().copied())
        .collect();
    log.set_result(&format!(
        "{} of {} chapters analyzed: {} entities, {} facts",
        saved.len(),
        outcomes.len(),
        saved.iter().map(|item| item.entities).sum::<usize>(),
        saved.iter().map(|item| item.facts).sum::<usize>()
    ));
    let failed = failures(outcomes);
    if let Some((_, first)) = failed.first() {
        return Err(TaskOutcome::Failed(format!(
            "{} of {} chapters failed: {first}",
            failed.len(),
            outcomes.len()
        )));
    }
    if any_cancelled(outcomes) {
        return Err(TaskOutcome::Cancelled);
    }
    Ok(())
}

fn ignore_progress(_value: u8) {}

fn failed(error: PipelineError) -> TaskOutcome {
    TaskOutcome::Failed(error.detail)
}

fn outcome_of(error: AnalyzeError) -> TaskOutcome {
    match error {
        AnalyzeError::Cancelled => TaskOutcome::Cancelled,
        AnalyzeError::Failed(message) => TaskOutcome::Failed(message),
    }
}

fn pipeline_error(error: KnowledgeError) -> PipelineError {
    let code = match error.code {
        KnowledgeErrorCode::NoWorkspace => PipelineErrorCode::NoWorkspace,
        KnowledgeErrorCode::NotFound => PipelineErrorCode::NotFound,
        KnowledgeErrorCode::Io => PipelineErrorCode::Io,
        KnowledgeErrorCode::Db => PipelineErrorCode::Db,
        KnowledgeErrorCode::Task => PipelineErrorCode::Task,
        KnowledgeErrorCode::InvalidInput
        | KnowledgeErrorCode::TextNotFound
        | KnowledgeErrorCode::RefNotFound
        | KnowledgeErrorCode::EvidenceInvalid => PipelineErrorCode::InvalidInput,
    };
    PipelineError::new(code, error.detail)
}
