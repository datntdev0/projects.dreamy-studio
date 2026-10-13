use serde_json::Value;
use serde_json::json;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;

use crate::features::novel::knowledge::models::AnalysisEntity;
use crate::features::novel::knowledge::models::AnalysisEvidence;
use crate::features::novel::knowledge::models::AnalysisFact;
use crate::features::novel::knowledge::models::ChapterDraft;
use crate::features::pipeline::analyzer::AnalyzeError;
use crate::features::pipeline::analyzer::Analyzer;
use crate::features::pipeline::analyzer::CandidateChapter;
use crate::features::pipeline::analyzer::CandidateJob;
use crate::features::pipeline::analyzer::FactsJob;
use crate::features::pipeline::log::TaskLog;

#[derive(Clone)]
pub struct Entity {
    pub aliases: Vec<&'static str>,
    pub kind: &'static str,
    pub name: &'static str,
    pub paragraph: usize,
    pub titles: Vec<&'static str>,
}

impl Entity {
    pub fn new(kind: &'static str, name: &'static str) -> Self {
        Self {
            aliases: Vec::new(),
            kind,
            name,
            paragraph: 1,
            titles: Vec::new(),
        }
    }

    pub fn aliases(mut self, aliases: &[&'static str]) -> Self {
        self.aliases = aliases.to_vec();
        self
    }

    pub fn at(mut self, paragraph: usize) -> Self {
        self.paragraph = paragraph;
        self
    }

    pub fn titles(mut self, titles: &[&'static str]) -> Self {
        self.titles = titles.to_vec();
        self
    }
}

#[derive(Clone)]
pub struct Link {
    pub object: Option<&'static str>,
    pub paragraph: usize,
    pub pred: &'static str,
    pub subject: &'static str,
}

impl Link {
    pub fn new(pred: &'static str, subject: &'static str, object: Option<&'static str>) -> Self {
        Self {
            object,
            paragraph: 1,
            pred,
            subject,
        }
    }

    pub fn at(mut self, paragraph: usize) -> Self {
        self.paragraph = paragraph;
        self
    }
}

#[derive(Clone, Default)]
pub struct Draft {
    pub entities: Vec<Entity>,
    pub facts: Vec<Link>,
    pub links: Vec<Link>,
}

impl Draft {
    pub fn entities(entities: Vec<Entity>) -> Self {
        Self {
            entities,
            ..Self::default()
        }
    }

    pub fn with_facts(mut self, facts: Vec<Link>) -> Self {
        self.facts = facts;
        self
    }

    pub fn with_links(mut self, links: Vec<Link>) -> Self {
        self.links = links;
        self
    }
}

pub enum Script {
    ByTitle(Vec<(&'static str, Draft)>),
    Cancelled,
    Empty,
    FactsFailure {
        draft: Draft,
        message: String,
        title: &'static str,
    },
    Failure(String),
    Fixed(Draft),
}

pub struct ScriptedAnalyzer {
    candidate_jobs: Mutex<Vec<CandidateJob>>,
    facts_jobs: Mutex<Vec<FactsJob>>,
    script: Script,
}

impl ScriptedAnalyzer {
    pub fn new(script: Script) -> Arc<Self> {
        Arc::new(Self {
            candidate_jobs: Mutex::new(Vec::new()),
            facts_jobs: Mutex::new(Vec::new()),
            script,
        })
    }

    pub fn candidate_jobs(&self) -> Vec<CandidateJob> {
        self.candidate_jobs.lock().unwrap().clone()
    }

    pub fn facts_jobs(&self) -> Vec<FactsJob> {
        self.facts_jobs.lock().unwrap().clone()
    }

    fn draft_for(&self, title: &str) -> Draft {
        match &self.script {
            Script::ByTitle(drafts) => drafts
                .iter()
                .find(|(name, _)| *name == title)
                .map(|(_, draft)| draft.clone())
                .unwrap_or_default(),
            Script::FactsFailure { draft, .. } | Script::Fixed(draft) => draft.clone(),
            Script::Cancelled | Script::Empty | Script::Failure(_) => Draft::default(),
        }
    }
}

impl Analyzer for ScriptedAnalyzer {
    fn candidates(
        &self,
        job: &CandidateJob,
        _log: &TaskLog,
        _progress: &dyn Fn(u8),
        _cancel: &AtomicBool,
    ) -> Result<Vec<ChapterDraft>, AnalyzeError> {
        self.candidate_jobs.lock().unwrap().push(job.clone());
        match &self.script {
            Script::Cancelled => Err(AnalyzeError::Cancelled),
            Script::Failure(reason) => Err(AnalyzeError::Failed(reason.clone())),
            _ => Ok(job
                .chapters
                .iter()
                .map(|chapter| candidates_of(chapter, &self.draft_for(&chapter.title)))
                .collect()),
        }
    }

    fn facts(
        &self,
        job: &FactsJob,
        _log: &TaskLog,
        _progress: &dyn Fn(u8),
        _cancel: &AtomicBool,
    ) -> Result<Vec<AnalysisFact>, AnalyzeError> {
        self.facts_jobs.lock().unwrap().push(job.clone());
        if let Script::FactsFailure { message, title, .. } = &self.script
            && job.title == *title
        {
            return Err(AnalyzeError::Failed(message.clone()));
        }
        let draft = self.draft_for(&job.title);
        Ok(draft
            .facts
            .iter()
            .enumerate()
            .map(|(index, link)| fact_of(index, link, &job.entities, &job.paragraphs))
            .collect())
    }
}

pub fn analysis_request(novel_id: i64, lang: &str, batches: &[&[&str]]) -> Value {
    let tasks: Vec<Value> = batches
        .iter()
        .map(|batch| {
            let subtasks: Vec<Value> = batch.iter().map(|id| json!({ "id": id })).collect();
            json!({ "chapterId": batch[0], "subtasks": subtasks })
        })
        .collect();
    json!({ "kind": "analysis", "novelId": novel_id, "lang": lang, "tasks": tasks })
}

pub fn persona_draft() -> Draft {
    Draft::entities(vec![
        Entity::new("persona", "艾琳")
            .titles(&["勇者"])
            .aliases(&["小艾"]),
        Entity::new("character", "Aileen"),
    ])
    .with_links(vec![Link::new("persona_of", "艾琳", Some("Aileen"))])
    .with_facts(vec![Link::new("occupation", "艾琳", None)])
}

fn candidates_of(chapter: &CandidateChapter, draft: &Draft) -> ChapterDraft {
    let entities: Vec<AnalysisEntity> = draft
        .entities
        .iter()
        .enumerate()
        .map(|(index, entity)| entity_of(index, entity, &chapter.paragraphs))
        .collect();
    let facts = draft
        .links
        .iter()
        .enumerate()
        .map(|(index, link)| fact_of(index, link, &entities, &chapter.paragraphs))
        .collect();
    ChapterDraft { entities, facts }
}

fn entity_of(index: usize, entity: &Entity, paragraphs: &[String]) -> AnalysisEntity {
    AnalysisEntity {
        id: format!("E{}", index + 1),
        kind: entity.kind.to_string(),
        name: entity.name.to_string(),
        titles: strings_of(&entity.titles),
        aliases: strings_of(&entity.aliases),
        ev: vec![evidence_of(paragraphs, entity.paragraph)],
    }
}

fn evidence_of(paragraphs: &[String], paragraph: usize) -> AnalysisEvidence {
    AnalysisEvidence {
        p: paragraph,
        q: paragraphs[paragraph - 1].clone(),
    }
}

fn fact_of(
    index: usize,
    link: &Link,
    entities: &[AnalysisEntity],
    paragraphs: &[String],
) -> AnalysisFact {
    AnalysisFact {
        id: format!("F{}", index + 1),
        pred: link.pred.to_string(),
        subject: local_id_of(entities, link.subject),
        object: link.object.map(|name| local_id_of(entities, name)),
        ev: vec![evidence_of(paragraphs, link.paragraph)],
    }
}

fn local_id_of(entities: &[AnalysisEntity], name: &str) -> String {
    entities
        .iter()
        .find(|entity| entity.name == name)
        .unwrap_or_else(|| panic!("the script names no entity {name}"))
        .id
        .clone()
}

fn strings_of(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| value.to_string()).collect()
}
