use crate::features::preproduction::scripting::candidates::Candidate;
use crate::features::preproduction::scripting::candidates::NEW_SPEAKER_PREFIX;
use crate::features::preproduction::scripting::candidates::same_name;
use crate::features::preproduction::scripting::candidates::speaker_name;
use crate::features::preproduction::scripting::files::ScriptFiles;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::service::EXTRA_KIND;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::features::preproduction::scripting::service::commit_unit;
use crate::features::preproduction::scripting::service::existing_unit;
use crate::features::preproduction::scripting::service::new_cast_id;
use crate::features::preproduction::scripting::service::next_color;
use crate::features::preproduction::scripting::service::require_script;
use crate::features::project::models::ProjectSummary;
use crate::models::error::AppResult;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;
use std::collections::HashSet;
use std::path::Path;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ChapterDraft {
    pub blocks: Vec<ScriptBlock>,
    pub new_cast: Vec<String>,
    pub candidates: Vec<Candidate>,
}

impl ChapterDraft {
    pub fn speakers(&self) -> Vec<CastMember> {
        let mut members: Vec<CastMember> = self
            .candidates
            .iter()
            .enumerate()
            .map(|(index, person)| person.to_member(index as i64))
            .collect();
        let spoken = self.blocks.iter().map(|block| block.who.as_str());
        let declared = self.new_cast.iter().map(String::as_str);
        for who in spoken.chain(declared) {
            if !is_listed(&members, who) {
                members.push(new_speaker(speaker_name(who)));
            }
        }
        members
    }
}

fn is_listed(members: &[CastMember], who: &str) -> bool {
    let name = speaker_name(who);
    name.is_empty()
        || members
            .iter()
            .any(|member| member.id == who.trim() || same_name(&member.name, name))
}

fn new_speaker(name: &str) -> CastMember {
    CastMember {
        id: format!("{NEW_SPEAKER_PREFIX}{name}"),
        name: name.to_string(),
        kind: EXTRA_KIND.to_string(),
        c: 0,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChapterCommit {
    pub unit: ScriptUnit,
    pub remap: BTreeMap<String, String>,
}

impl ScriptingWorkspace {
    pub fn chapter_commit(
        &self,
        project_id: i64,
        unit_id: &str,
        draft: ChapterDraft,
    ) -> AppResult<ChapterCommit> {
        let root = self.projects.dir().to_path_buf();
        self.projects.with_project(project_id, |project, dir| {
            commit_chapter(&root, project, dir, unit_id, draft)
        })
    }
}

struct Roster {
    people: Vec<Candidate>,
    cast: Vec<CastMember>,
}

impl Roster {
    fn new(cast: Vec<CastMember>, candidates: Vec<Candidate>) -> Self {
        Self {
            people: merge_cast(candidates, &cast),
            cast,
        }
    }

    fn assign(&mut self, blocks: &mut [ScriptBlock], new_cast: &[String]) {
        for block in blocks.iter_mut() {
            block.who = self.speaker(&block.who);
        }
        for name in new_cast {
            self.speaker(name);
        }
    }

    fn speaker(&mut self, who: &str) -> String {
        let who = who.trim();
        if speaker_name(who).is_empty() {
            return String::new();
        }
        let person = match self.find(who) {
            Some(person) => person.clone(),
            None => self.stranger(speaker_name(who)),
        };
        self.enlist(&person);
        person.id
    }

    fn find(&self, who: &str) -> Option<&Candidate> {
        let name = speaker_name(who);
        let by_id = if who.starts_with(NEW_SPEAKER_PREFIX) {
            None
        } else {
            self.people.iter().find(|person| person.id == who)
        };
        by_id
            .or_else(|| {
                self.people
                    .iter()
                    .find(|person| same_name(&person.name, name))
            })
            .or_else(|| self.by_unique_alias(name))
    }

    fn by_unique_alias(&self, name: &str) -> Option<&Candidate> {
        let mut found = self.people.iter().filter(|person| person.answers_to(name));
        match (found.next(), found.next()) {
            (Some(person), None) => Some(person),
            _ => None,
        }
    }

    fn stranger(&mut self, name: &str) -> Candidate {
        let person = Candidate {
            id: new_cast_id(&self.cast),
            name: name.to_string(),
            kind: EXTRA_KIND.to_string(),
            aliases: Vec::new(),
        };
        self.people.push(person.clone());
        person
    }

    fn enlist(&mut self, person: &Candidate) {
        if person.is_narrator() || self.cast.iter().any(|member| member.id == person.id) {
            return;
        }
        let color = next_color(&self.cast);
        self.cast.push(person.to_member(color));
    }
}

fn merge_cast(candidates: Vec<Candidate>, cast: &[CastMember]) -> Vec<Candidate> {
    let mut people = candidates;
    for member in cast {
        let same = people
            .iter_mut()
            .find(|person| person.id == member.id || same_name(&person.name, &member.name));
        match same {
            Some(person) => {
                person.id.clone_from(&member.id);
                person.kind.clone_from(&member.kind);
            }
            None => people.push(Candidate::from_member(member)),
        }
    }
    people
}

fn commit_chapter(
    root: &Path,
    project: &ProjectSummary,
    dir: &Path,
    unit_id: &str,
    draft: ChapterDraft,
) -> AppResult<ChapterCommit> {
    let files = ScriptFiles::new(dir);
    let mut stored = require_script(&files)?;
    let current = existing_unit(root, project, &files, &stored, unit_id)?;
    let mut roster = Roster::new(std::mem::take(&mut stored.cast), draft.candidates);
    let mut blocks = draft.blocks;
    roster.assign(&mut blocks, &draft.new_cast);
    stored.cast = roster.cast;
    let temp_ids: Vec<String> = blocks.iter().map(|block| block.id.clone()).collect();
    let draft_unit = ScriptUnit {
        blocks: Some(blocks),
        ..current
    };
    let unit = commit_unit(&files, &mut stored, &HashSet::new(), draft_unit)?;
    let remap = id_remap(&temp_ids, unit.blocks.as_deref().unwrap_or_default());
    Ok(ChapterCommit { unit, remap })
}

fn id_remap(temp_ids: &[String], blocks: &[ScriptBlock]) -> BTreeMap<String, String> {
    temp_ids
        .iter()
        .zip(blocks)
        .filter(|(temp, _)| !temp.is_empty())
        .map(|(temp, block)| (temp.clone(), block.id.clone()))
        .collect()
}
