use crate::features::preproduction::scripting::candidates::Candidate;
use crate::features::preproduction::scripting::candidates::NEW_SPEAKER_PREFIX;
use crate::features::preproduction::scripting::candidates::same_name;
use crate::features::preproduction::scripting::candidates::speaker_name;
use crate::features::preproduction::scripting::files::ScriptFiles;
use crate::features::preproduction::scripting::files::require_unit_id;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptFile;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::review::assign_block_ids;
use crate::features::preproduction::scripting::service::ScriptingWorkspace;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use chrono::SecondsFormat;
use chrono::Utc;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;
use std::collections::HashSet;
use std::path::Path;
use uuid::Uuid;

const EXTRA_KIND: &str = "extra";
const MEMBER_ID_PREFIX: &str = "spk";
const MEMBER_ID_LENGTH: usize = 9;
const NO_SCRIPT: &str = "this project has no script yet";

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
        self.projects
            .with_project(project_id, |_, dir| commit_chapter(dir, unit_id, draft))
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
            id: new_member_id(),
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
        let color = self.cast.iter().map(|member| member.c).max().unwrap_or(-1) + 1;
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

fn new_member_id() -> String {
    let suffix: String = Uuid::new_v4()
        .simple()
        .to_string()
        .chars()
        .take(MEMBER_ID_LENGTH)
        .collect();
    format!("{MEMBER_ID_PREFIX}{suffix}")
}

fn commit_chapter(dir: &Path, unit_id: &str, draft: ChapterDraft) -> AppResult<ChapterCommit> {
    require_unit_id(unit_id)?;
    let files = ScriptFiles::new(dir);
    let mut stored = files
        .read_script()?
        .ok_or_else(|| AppError::not_found(NO_SCRIPT))?;
    let current = current_unit(&files, &stored, unit_id)?;
    let mut roster = Roster::new(std::mem::take(&mut stored.cast), draft.candidates);
    let mut blocks = draft.blocks;
    roster.assign(&mut blocks, &draft.new_cast);
    stored.cast = roster.cast;
    let temp_ids: Vec<String> = blocks.iter().map(|block| block.id.clone()).collect();
    stored.seq = assign_block_ids(&mut blocks, &HashSet::new(), stored.seq);
    let remap = id_remap(&temp_ids, &blocks);
    let unit = ScriptUnit {
        blocks: Some(blocks),
        updated: now_stamp(),
        ..current
    };
    write_unit(&files, &mut stored, &unit)?;
    Ok(ChapterCommit { unit, remap })
}

fn current_unit(files: &ScriptFiles, stored: &ScriptFile, unit_id: &str) -> AppResult<ScriptUnit> {
    match stored.units.iter().find(|head| head.id == unit_id) {
        Some(head) => Ok(ScriptUnit::join(head.clone(), files.read_unit(unit_id)?)),
        None => Ok(ScriptUnit {
            id: unit_id.to_string(),
            chapter_id: Some(unit_id.to_string()),
            ..ScriptUnit::default()
        }),
    }
}

fn id_remap(temp_ids: &[String], blocks: &[ScriptBlock]) -> BTreeMap<String, String> {
    temp_ids
        .iter()
        .zip(blocks)
        .filter(|(temp, _)| !temp.is_empty())
        .map(|(temp, block)| (temp.clone(), block.id.clone()))
        .collect()
}

fn write_unit(files: &ScriptFiles, stored: &mut ScriptFile, unit: &ScriptUnit) -> AppResult<()> {
    let (head, body) = unit.clone().split();
    files.write_unit(&head.id, &body)?;
    match stored.units.iter_mut().find(|known| known.id == head.id) {
        Some(known) => *known = head,
        None => stored.units.push(head),
    }
    files.write_script(stored)
}

fn now_stamp() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}
