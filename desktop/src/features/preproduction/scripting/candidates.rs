use crate::features::novel::knowledge::models::KnowledgeEntity;
use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::review::NARRATOR_ID;
use serde::Deserialize;
use serde::Serialize;

pub const KB_KIND: &str = "kb";
pub const NEW_SPEAKER_PREFIX: &str = "new:";
const KB_CHARACTER: &str = "character";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Candidate {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub aliases: Vec<String>,
}

impl Candidate {
    pub fn from_member(member: &CastMember) -> Self {
        Self {
            id: member.id.clone(),
            name: member.name.clone(),
            kind: member.kind.clone(),
            aliases: Vec::new(),
        }
    }

    pub fn to_member(&self, color: i64) -> CastMember {
        CastMember {
            id: self.id.clone(),
            name: self.name.clone(),
            kind: self.kind.clone(),
            c: color,
        }
    }

    pub fn is_narrator(&self) -> bool {
        self.id == NARRATOR_ID
    }

    pub fn answers_to(&self, name: &str) -> bool {
        self.aliases.iter().any(|alias| same_name(alias, name))
    }

    pub fn line(&self) -> String {
        if self.aliases.is_empty() {
            format!("{} — {}", self.id, self.name)
        } else {
            format!("{} — {} ({})", self.id, self.name, self.aliases.join(", "))
        }
    }

    fn is_mentioned_in(&self, lowered_text: &str) -> bool {
        std::iter::once(&self.name)
            .chain(&self.aliases)
            .map(|label| label.trim().to_lowercase())
            .any(|label| !label.is_empty() && lowered_text.contains(&label))
    }
}

pub fn same_name(left: &str, right: &str) -> bool {
    left.trim().to_lowercase() == right.trim().to_lowercase()
}

pub fn speaker_name(who: &str) -> &str {
    who.strip_prefix(NEW_SPEAKER_PREFIX).unwrap_or(who).trim()
}

pub fn chapter_candidates(
    cast: &[CastMember],
    knowledge: Option<&WireKnowledge>,
    chapter_text: &str,
) -> Vec<Candidate> {
    let characters = knowledge.map(kb_characters).unwrap_or_default();
    let lowered = chapter_text.to_lowercase();
    merged_people(cast, &characters)
        .into_iter()
        .filter(|person| person.is_narrator() || person.is_mentioned_in(&lowered))
        .collect()
}

fn merged_people(cast: &[CastMember], characters: &[&KnowledgeEntity]) -> Vec<Candidate> {
    let mut people: Vec<Candidate> = cast
        .iter()
        .map(|member| member_candidate(member, characters))
        .collect();
    for entity in characters {
        let known = people
            .iter()
            .any(|person| person.id == entity.id || same_name(&person.name, &entity.name));
        if !known {
            people.push(entity_candidate(entity));
        }
    }
    people
}

fn member_candidate(member: &CastMember, characters: &[&KnowledgeEntity]) -> Candidate {
    let entity = characters
        .iter()
        .find(|entity| entity.id == member.id)
        .or_else(|| {
            characters
                .iter()
                .find(|entity| same_name(&entity.name, &member.name))
        });
    Candidate {
        aliases: entity
            .map(|entity| entity_aliases(entity))
            .unwrap_or_default(),
        ..Candidate::from_member(member)
    }
}

fn entity_candidate(entity: &KnowledgeEntity) -> Candidate {
    Candidate {
        id: entity.id.clone(),
        name: entity.name.clone(),
        kind: KB_KIND.to_string(),
        aliases: entity_aliases(entity),
    }
}

fn entity_aliases(entity: &KnowledgeEntity) -> Vec<String> {
    let mut aliases: Vec<String> = Vec::new();
    for alias in entity.titles.iter().chain(&entity.aliases) {
        let alias = alias.trim();
        let repeated = aliases.iter().any(|known| same_name(known, alias));
        if !alias.is_empty() && !same_name(alias, &entity.name) && !repeated {
            aliases.push(alias.to_string());
        }
    }
    aliases
}

fn kb_characters(knowledge: &WireKnowledge) -> Vec<&KnowledgeEntity> {
    let all: Vec<&KnowledgeEntity> = knowledge
        .items
        .iter()
        .filter_map(character_entity)
        .collect();
    all.iter()
        .copied()
        .filter(|entity| !is_duplicate(entity, &all))
        .collect()
}

fn character_entity(item: &KnowledgeItem) -> Option<&KnowledgeEntity> {
    match item {
        KnowledgeItem::Entity(entity) if entity.entity_type == KB_CHARACTER => Some(entity),
        _ => None,
    }
}

fn is_duplicate(entity: &KnowledgeEntity, all: &[&KnowledgeEntity]) -> bool {
    all.iter().any(|other| {
        !std::ptr::eq(*other, entity)
            && other.name.len() > entity.name.len()
            && other.name.contains(entity.name.as_str())
    })
}
