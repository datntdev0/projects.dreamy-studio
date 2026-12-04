use crate::features::novel::knowledge::models::KnowledgeEntity;
use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::novel::knowledge::models::WireKnowledge;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use serde::Serialize;
use std::collections::HashSet;

pub const NARRATOR_ID: &str = "narr";
pub const PROVISIONAL_PREFIX: &str = "N";
pub const BLOCK_PREFIX: &str = "B";
const NARRATOR_NAME: &str = "Narrator";
const NARRATOR_KIND: &str = "narrator";
const KB_KIND: &str = "kb";
const KB_CHARACTER: &str = "character";
const NARRATED_PRESETS: [&str; 2] = ["audiobook", "storybook"];
const SPOKEN_TYPES: [&str; 4] = ["heading", "narration", "dialogue", "action"];
const DEFAULT_SCENE_TIME: &str = "MORNING";
const DEFAULT_SHOT: &str = "WIDE";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockIssue {
    pub index: usize,
    pub id: String,
    pub error: String,
}

pub struct ReviewBasis<'a> {
    pub types: &'a [String],
    pub cast: &'a [CastMember],
    pub current: &'a [ScriptBlock],
}

pub fn block_template() -> ScriptBlock {
    ScriptBlock {
        time: DEFAULT_SCENE_TIME.to_string(),
        shot: DEFAULT_SHOT.to_string(),
        ..ScriptBlock::default()
    }
}

pub fn kb_characters(knowledge: &WireKnowledge) -> Vec<&KnowledgeEntity> {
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

pub fn cast_of(
    preset: &str,
    characters: &[&KnowledgeEntity],
    extra: &[CastMember],
) -> Vec<CastMember> {
    let narrator = NARRATED_PRESETS
        .contains(&preset)
        .then(narrator_member)
        .into_iter();
    let members = characters
        .iter()
        .enumerate()
        .map(|(index, entity)| CastMember {
            id: entity.id.clone(),
            name: entity.name.clone(),
            kind: KB_KIND.to_string(),
            c: index as i64,
        });
    narrator
        .chain(members)
        .chain(extra.iter().cloned())
        .collect()
}

pub fn validate_blocks(basis: &ReviewBasis, blocks: &[ScriptBlock]) -> Vec<BlockIssue> {
    let known: HashSet<&str> = basis
        .current
        .iter()
        .map(|block| block.id.as_str())
        .collect();
    let speakers: HashSet<&str> = basis
        .cast
        .iter()
        .map(|member| member.id.as_str())
        .chain(basis.current.iter().map(|block| block.who.as_str()))
        .collect();
    let mut seen = HashSet::new();
    let mut issues = Vec::new();
    for (index, block) in blocks.iter().enumerate() {
        let errors = block_errors(basis, block, &known, &speakers, &mut seen);
        issues.extend(errors.into_iter().map(|error| BlockIssue {
            index,
            id: block.id.clone(),
            error,
        }));
    }
    issues
}

pub fn fill_ids(blocks: &mut [ScriptBlock], prefix: &str, seq: i64) -> i64 {
    let mut seq = seq;
    for block in blocks.iter_mut().filter(|block| block.id.is_empty()) {
        seq += 1;
        block.id = format!("{prefix}{seq}");
    }
    seq
}

pub fn spoken_words(blocks: &[ScriptBlock]) -> i64 {
    blocks
        .iter()
        .filter(|block| SPOKEN_TYPES.contains(&block.kind.as_str()))
        .map(|block| block.text.split_whitespace().count() as i64)
        .sum()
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

fn narrator_member() -> CastMember {
    CastMember {
        id: NARRATOR_ID.to_string(),
        name: NARRATOR_NAME.to_string(),
        kind: NARRATOR_KIND.to_string(),
        c: -1,
    }
}

fn block_errors<'a>(
    basis: &ReviewBasis,
    block: &'a ScriptBlock,
    known: &HashSet<&str>,
    speakers: &HashSet<&str>,
    seen: &mut HashSet<&'a str>,
) -> Vec<String> {
    let mut errors = Vec::new();
    if !basis.types.contains(&block.kind) {
        errors.push(format!(
            "type '{}' is not allowed; use one of {}",
            block.kind,
            basis.types.join(", ")
        ));
    }
    if !block.id.is_empty() {
        if !seen.insert(block.id.as_str()) {
            errors.push(format!("id '{}' is used more than once", block.id));
        }
        if !known.contains(block.id.as_str()) {
            errors.push(format!(
                "id '{}' is not in the unit; send null for a new block",
                block.id
            ));
        }
    }
    if !block.who.is_empty() && !speakers.contains(block.who.as_str()) {
        errors.push(format!("who '{}' is not in the cast", block.who));
    }
    if block.ms < 0 {
        errors.push("ms must be 0 or more".to_string());
    }
    if block.kind == "dialogue" && block.who.is_empty() {
        errors.push("a dialogue needs who".to_string());
    }
    if block.kind == "scene" && block.loc.trim().is_empty() {
        errors.push("a scene needs loc".to_string());
    }
    errors
}
