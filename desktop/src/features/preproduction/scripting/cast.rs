use crate::features::novel::knowledge::models::KnowledgeEntity;
use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::project::models::ProjectSummary;

pub const NARRATOR_ID: &str = "narr";
pub const SOURCE_LANG: &str = "src";

const NARRATION_TYPE: &str = "narration";
const CHARACTER_TYPE: &str = "character";
const NARRATOR_KIND: &str = "narrator";
const KNOWLEDGE_KIND: &str = "kb";
const TRANSLATION_KIND: &str = "translation";
const ENGLISH: &str = "EN";
const VIETNAMESE: &str = "VI";

pub fn knowledge_lang(project: &ProjectSummary) -> &'static str {
    if project.src_kind.as_deref() != Some(TRANSLATION_KIND) {
        return SOURCE_LANG;
    }
    if project.src_lang.as_deref() == Some(ENGLISH) {
        ENGLISH
    } else {
        VIETNAMESE
    }
}

pub fn project_cast(script: &Script, knowledge: Option<&WireKnowledge>) -> Vec<CastMember> {
    let narrator = script
        .cfg
        .types
        .iter()
        .any(|kind| kind == NARRATION_TYPE)
        .then(narrator_member);
    narrator
        .into_iter()
        .chain(knowledge_members(knowledge))
        .chain(script.extra_cast.iter().cloned())
        .collect()
}

fn narrator_member() -> CastMember {
    CastMember {
        id: NARRATOR_ID.to_string(),
        name: "Narrator".to_string(),
        kind: NARRATOR_KIND.to_string(),
        c: -1,
    }
}

fn knowledge_members(knowledge: Option<&WireKnowledge>) -> Vec<CastMember> {
    distinct_characters(knowledge)
        .into_iter()
        .enumerate()
        .map(|(index, entity)| CastMember {
            id: entity.id.clone(),
            name: entity.name.clone(),
            kind: KNOWLEDGE_KIND.to_string(),
            c: index as i64,
        })
        .collect()
}

fn distinct_characters(knowledge: Option<&WireKnowledge>) -> Vec<&KnowledgeEntity> {
    let all: Vec<&KnowledgeEntity> = knowledge
        .into_iter()
        .flat_map(|snapshot| snapshot.items.iter())
        .filter_map(character_of)
        .collect();
    all.iter()
        .copied()
        .filter(|entity| !is_contained(entity, &all))
        .collect()
}

fn character_of(item: &KnowledgeItem) -> Option<&KnowledgeEntity> {
    match item {
        KnowledgeItem::Entity(entity) if entity.entity_type == CHARACTER_TYPE => Some(entity),
        _ => None,
    }
}

fn is_contained(entity: &KnowledgeEntity, all: &[&KnowledgeEntity]) -> bool {
    all.iter()
        .any(|other| other.name.len() > entity.name.len() && other.name.contains(&entity.name))
}
