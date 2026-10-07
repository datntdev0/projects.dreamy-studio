use crate::features::novel::knowledge::merge::LoadedChapter;
use crate::features::novel::knowledge::merge::entity_id;
use crate::features::novel::knowledge::merge::fact_id;
use crate::features::novel::knowledge::merge::merge;
use crate::features::novel::knowledge::merge::resolve_fact;
use crate::features::novel::knowledge::models::AnalysisEntity;
use crate::features::novel::knowledge::models::AnalysisEvidence;
use crate::features::novel::knowledge::models::AnalysisFact;
use crate::features::novel::knowledge::models::ChapterAnalysis;
use crate::features::novel::knowledge::models::EvidenceRef;
use crate::features::novel::knowledge::models::KnowledgeEdit;
use crate::features::novel::knowledge::models::KnowledgeEntity;
use crate::features::novel::knowledge::models::KnowledgeError;
use crate::features::novel::knowledge::models::KnowledgeErrorCode;
use crate::features::novel::knowledge::models::KnowledgeItem;
use crate::features::novel::knowledge::models::KnowledgeLang;
use crate::features::novel::knowledge::models::KnowledgeResult;
use crate::features::novel::knowledge::ontology::Ontology;
use crate::features::novel::knowledge::ontology::PredicateDef;
use crate::features::novel::knowledge::ontology::PredicateKind;
use crate::features::novel::knowledge::text::contains;
use crate::features::novel::knowledge::text::norm;
use std::collections::HashMap;
use std::collections::HashSet;

const PERSONA: &str = "persona";
const CHARACTER: &str = "character";
const PERSONA_OF: &str = "persona_of";

type Grouped = Vec<(usize, Vec<AnalysisEvidence>)>;

#[derive(Clone, Copy)]
enum Prop {
    Titles,
    Aliases,
}

impl Prop {
    fn list(self, entity: &AnalysisEntity) -> &[String] {
        match self {
            Prop::Titles => &entity.titles,
            Prop::Aliases => &entity.aliases,
        }
    }

    fn list_mut(self, entity: &mut AnalysisEntity) -> &mut Vec<String> {
        match self {
            Prop::Titles => &mut entity.titles,
            Prop::Aliases => &mut entity.aliases,
        }
    }
}

struct FactKey {
    pred: String,
    subject: String,
    object: Option<String>,
}

enum Target {
    Entity(String),
    Fact(FactKey),
}

#[derive(Clone, Copy)]
enum Slot {
    Entity(usize),
    Fact(usize),
}

struct NewEntity<'a> {
    reference: &'a str,
    entity_type: &'a str,
    name: &'a str,
    titles: &'a [String],
    aliases: &'a [String],
    ev: &'a [EvidenceRef],
}

struct NewFact<'a> {
    reference: &'a str,
    pred: &'a str,
    subject: &'a str,
    object: Option<&'a str>,
    ev: &'a [EvidenceRef],
}

struct FactRef {
    pub chapter: usize,
    pub index: usize,
    pub id: String,
    pub pred: String,
    pub subject: String,
    pub object: Option<String>,
}

pub fn apply(
    chapters: &mut Vec<LoadedChapter>,
    edits: &[KnowledgeEdit],
) -> KnowledgeResult<HashMap<String, String>> {
    let mut work = chapters.clone();
    let mut remap = HashMap::new();
    for edit in edits {
        apply_one(&mut work, &mut remap, edit)?;
    }
    for (after, before) in work.iter_mut().zip(chapters.iter()) {
        after.dirty = before.dirty || after.file != before.file;
    }
    *chapters = work;
    Ok(remap)
}

fn apply_one(
    chapters: &mut [LoadedChapter],
    remap: &mut HashMap<String, String>,
    edit: &KnowledgeEdit,
) -> KnowledgeResult<()> {
    match edit {
        KnowledgeEdit::Rename { id, name } => rename(chapters, remap, id, name),
        KnowledgeEdit::Retype { id, entity_type } => retype(chapters, remap, id, entity_type),
        KnowledgeEdit::Del { id } => del(chapters, remap, id),
        KnowledgeEdit::Merge { sources, target } => {
            merge_entities(chapters, remap, sources, target)
        }
        KnowledgeEdit::Fact {
            id,
            pred,
            subject,
            object,
        } => change_fact(
            chapters,
            remap,
            id,
            FactChange {
                pred: pred.as_deref(),
                subject: subject.as_deref(),
                object: object.as_deref(),
            },
        ),
        KnowledgeEdit::Props {
            id,
            titles,
            aliases,
        } => props(chapters, remap, id, titles.as_deref(), aliases.as_deref()),
        KnowledgeEdit::Evidence { id, add, remove } => evidence(
            chapters,
            remap,
            id,
            add.as_deref().unwrap_or_default(),
            remove.as_deref().unwrap_or_default(),
        ),
        KnowledgeEdit::AddEntity {
            reference,
            entity_type,
            name,
            titles,
            aliases,
            ev,
        } => add_entity(
            chapters,
            remap,
            NewEntity {
                reference,
                entity_type,
                name,
                titles: titles.as_deref().unwrap_or_default(),
                aliases: aliases.as_deref().unwrap_or_default(),
                ev,
            },
        ),
        KnowledgeEdit::AddFact {
            reference,
            pred,
            subject,
            object,
            ev,
        } => add_fact(
            chapters,
            remap,
            NewFact {
                reference,
                pred,
                subject,
                object: object.as_deref(),
                ev,
            },
        ),
        KnowledgeEdit::Character { persona } => character(chapters, remap, persona),
    }
}

fn resolve_id(remap: &HashMap<String, String>, id: &str) -> String {
    remap.get(id).cloned().unwrap_or_else(|| id.to_string())
}

fn record_remap(remap: &mut HashMap<String, String>, old: &str, new: &str) {
    for value in remap.values_mut() {
        if value == old {
            *value = new.to_string();
        }
    }
    remap.insert(old.to_string(), new.to_string());
    remap.retain(|key, value| key != value);
}

fn entity_locations(chapters: &[LoadedChapter], id: &str) -> Vec<(usize, usize)> {
    let mut found = Vec::new();
    for (chapter_index, chapter) in chapters.iter().enumerate() {
        for (entity_index, entity) in chapter.file.entities.iter().enumerate() {
            if entity_id(&entity.kind, &entity.name) == id {
                found.push((chapter_index, entity_index));
            }
        }
    }
    found
}

fn fact_refs(chapters: &[LoadedChapter]) -> Vec<FactRef> {
    let mut found = Vec::new();
    for (chapter_index, chapter) in chapters.iter().enumerate() {
        let ids = entity_ids(&chapter.file);
        for (index, fact) in chapter.file.facts.iter().enumerate() {
            if let Some(item) = fact_ref(chapter_index, index, fact, &ids) {
                found.push(item);
            }
        }
    }
    found
}

fn fact_locations(chapters: &[LoadedChapter], id: &str) -> Vec<(usize, usize)> {
    fact_refs(chapters)
        .into_iter()
        .filter(|item| item.id == id)
        .map(|item| (item.chapter, item.index))
        .collect()
}

fn next_local_id(file: &ChapterAnalysis, prefix: char) -> String {
    let ids: Vec<&str> = match prefix {
        'E' => file.entities.iter().map(|item| item.id.as_str()).collect(),
        _ => file.facts.iter().map(|item| item.id.as_str()).collect(),
    };
    let largest = ids
        .iter()
        .filter_map(|id| id.strip_prefix(prefix))
        .filter_map(|number| number.parse::<u64>().ok())
        .max()
        .unwrap_or(0);
    format!("{prefix}{}", largest + 1)
}

fn fold_entity(file: &mut ChapterAnalysis, keep: usize, drop: usize) {
    if keep == drop {
        return;
    }
    let dropped = file.entities.remove(drop);
    let keep = if drop < keep { keep - 1 } else { keep };
    let kept_id = file.entities[keep].id.clone();
    union_entity(&mut file.entities[keep], &dropped);
    retarget_facts(&mut file.facts, &dropped.id, &kept_id);
    tidy_facts(file);
}

fn tidy_facts(file: &mut ChapterAnalysis) {
    let facts = std::mem::take(&mut file.facts);
    let mut kept: Vec<AnalysisFact> = Vec::new();
    for fact in facts {
        if fact.object.as_deref() == Some(fact.subject.as_str()) {
            continue;
        }
        match kept.iter_mut().find(|item| same_fact_key(item, &fact)) {
            Some(item) => union_evidence(&mut item.ev, &fact.ev),
            None => kept.push(fact),
        }
    }
    file.facts = kept;
}

fn text_has(text: &Option<Vec<String>>, needle: &str) -> bool {
    let needle = norm(needle);
    if needle.is_empty() {
        return false;
    }
    text.as_deref()
        .is_some_and(|paragraphs| paragraphs.iter().any(|item| norm(item).contains(&needle)))
}

fn seq_list(chapters: &[LoadedChapter], indexes: &[usize]) -> String {
    indexes
        .iter()
        .map(|index| chapters[*index].seq.to_string())
        .collect::<Vec<_>>()
        .join(", ")
}

fn entity_ids(file: &ChapterAnalysis) -> HashMap<String, String> {
    file.entities
        .iter()
        .map(|entity| (entity.id.clone(), entity_id(&entity.kind, &entity.name)))
        .collect()
}

fn fact_ref(
    chapter: usize,
    index: usize,
    fact: &AnalysisFact,
    ids: &HashMap<String, String>,
) -> Option<FactRef> {
    let (subject, object) = resolve_fact(fact, ids)?;
    Some(FactRef {
        chapter,
        index,
        id: fact_id(&fact.pred, &subject, object.as_deref()),
        pred: fact.pred.clone(),
        subject,
        object,
    })
}

fn same_fact_key(left: &AnalysisFact, right: &AnalysisFact) -> bool {
    left.pred == right.pred && left.subject == right.subject && left.object == right.object
}

fn retarget_facts(facts: &mut [AnalysisFact], from: &str, to: &str) {
    for fact in facts {
        if fact.subject == from {
            fact.subject = to.to_string();
        }
        if fact.object.as_deref() == Some(from) {
            fact.object = Some(to.to_string());
        }
    }
}

fn union_entity(target: &mut AnalysisEntity, extra: &AnalysisEntity) {
    union_names(&mut target.titles, &extra.titles);
    union_names(&mut target.aliases, &extra.aliases);
    union_evidence(&mut target.ev, &extra.ev);
}

fn union_names(target: &mut Vec<String>, extra: &[String]) {
    let mut seen: HashSet<String> = target.iter().map(|value| norm(value)).collect();
    for value in extra {
        let key = norm(value);
        if !key.is_empty() && seen.insert(key) {
            target.push(value.clone());
        }
    }
}

fn union_evidence(target: &mut Vec<AnalysisEvidence>, extra: &[AnalysisEvidence]) {
    let mut seen: HashSet<(usize, String)> =
        target.iter().map(|item| (item.p, norm(&item.q))).collect();
    for item in extra {
        if seen.insert((item.p, norm(&item.q))) {
            target.push(item.clone());
        }
    }
}

fn error(code: KnowledgeErrorCode, detail: impl Into<String>) -> KnowledgeError {
    KnowledgeError::new(code, detail)
}

fn chapter_indexes(locations: &[(usize, usize)]) -> Vec<usize> {
    let mut indexes: Vec<usize> = locations.iter().map(|(chapter, _)| *chapter).collect();
    indexes.sort_unstable();
    indexes.dedup();
    indexes
}

fn local_ids_of(file: &ChapterAnalysis, id: &str) -> Vec<String> {
    file.entities
        .iter()
        .filter(|entity| entity_id(&entity.kind, &entity.name) == id)
        .map(|entity| entity.id.clone())
        .collect()
}

fn index_of_local(file: &ChapterAnalysis, local: &str) -> Option<usize> {
    file.entities.iter().position(|entity| entity.id == local)
}

fn entity_at(chapters: &[LoadedChapter], location: (usize, usize)) -> &AnalysisEntity {
    &chapters[location.0].file.entities[location.1]
}

fn existing_entity(chapters: &[LoadedChapter], id: &str) -> KnowledgeResult<Vec<(usize, usize)>> {
    let locations = entity_locations(chapters, id);
    if locations.is_empty() {
        return Err(KnowledgeError::not_found(format!("entity {id} not found")));
    }
    Ok(locations)
}

fn fold_collisions(file: &mut ChapterAnalysis, local: &str) {
    while let Some((keep, other)) = collision(file, local) {
        fold_entity(file, keep, other);
    }
}

fn collision(file: &ChapterAnalysis, local: &str) -> Option<(usize, usize)> {
    let keep = index_of_local(file, local)?;
    let entity = &file.entities[keep];
    let key = (entity.kind.as_str(), norm(&entity.name));
    let other = file.entities.iter().enumerate().position(|(index, item)| {
        index != keep && item.kind == key.0 && norm(&item.name) == key.1
    })?;
    Some((keep, other))
}

fn record_moves(
    chapters: &[LoadedChapter],
    remap: &mut HashMap<String, String>,
    before: &[FactRef],
    moves: &[(String, String)],
) {
    for (old, new) in moves {
        record_remap(remap, old, new);
    }
    let alive: HashSet<String> = fact_refs(chapters)
        .into_iter()
        .map(|item| item.id)
        .collect();
    for item in before {
        let subject = moved(moves, &item.subject);
        let object = item.object.as_deref().map(|id| moved(moves, id));
        let new = fact_id(&item.pred, &subject, object.as_deref());
        if new != item.id && alive.contains(&new) {
            record_remap(remap, &item.id, &new);
        }
    }
}

fn moved(moves: &[(String, String)], id: &str) -> String {
    moves
        .iter()
        .find(|(old, _)| old == id)
        .map(|(_, new)| new.clone())
        .unwrap_or_else(|| id.to_string())
}

fn rename(
    chapters: &mut [LoadedChapter],
    remap: &mut HashMap<String, String>,
    id: &str,
    name: &str,
) -> KnowledgeResult<()> {
    let id = resolve_id(remap, id);
    let locations = existing_entity(chapters, &id)?;
    let name = name.trim();
    if name.is_empty() {
        return Err(KnowledgeError::invalid("name must not be empty"));
    }
    let indexes = chapter_indexes(&locations);
    let kind = entity_at(chapters, locations[0]).kind.clone();
    if name_is_verified(&kind) {
        let missing: Vec<usize> = indexes
            .iter()
            .copied()
            .filter(|index| !text_has(&chapters[*index].text, name))
            .collect();
        if !missing.is_empty() {
            let detail = format!(
                "name not found in chapters {}",
                seq_list(chapters, &missing)
            );
            return Err(error(KnowledgeErrorCode::TextNotFound, detail));
        }
    }
    let before = fact_refs(chapters);
    for index in indexes {
        rename_in_file(&mut chapters[index].file, &id, name);
    }
    let moves = [(id, entity_id(&kind, name))];
    record_moves(chapters, remap, &before, &moves);
    Ok(())
}

fn rename_in_file(file: &mut ChapterAnalysis, id: &str, name: &str) {
    for local in local_ids_of(file, id) {
        if let Some(index) = index_of_local(file, &local) {
            file.entities[index].name = name.to_string();
        }
        fold_collisions(file, &local);
    }
}

fn retype(
    chapters: &mut [LoadedChapter],
    remap: &mut HashMap<String, String>,
    id: &str,
    new_type: &str,
) -> KnowledgeResult<()> {
    let id = resolve_id(remap, id);
    let locations = existing_entity(chapters, &id)?;
    if !Ontology::get()
        .types
        .iter()
        .any(|item| item.key == new_type)
    {
        return Err(KnowledgeError::invalid(format!("unknown type {new_type}")));
    }
    check_persona_leave(chapters, &locations, new_type)?;
    let name = entity_at(chapters, locations[0]).name.clone();
    let before = fact_refs(chapters);
    for index in chapter_indexes(&locations) {
        retype_in_file(&mut chapters[index].file, &id, new_type);
    }
    let moves = [(id, entity_id(new_type, &name))];
    record_moves(chapters, remap, &before, &moves);
    Ok(())
}

fn check_persona_leave(
    chapters: &[LoadedChapter],
    locations: &[(usize, usize)],
    new_type: &str,
) -> KnowledgeResult<()> {
    let leaving = new_type != PERSONA
        && locations.iter().any(|location| {
            let entity = entity_at(chapters, *location);
            entity.kind == PERSONA && !(entity.titles.is_empty() && entity.aliases.is_empty())
        });
    if leaving {
        return Err(KnowledgeError::invalid(
            "a persona with titles or aliases cannot change type",
        ));
    }
    Ok(())
}

fn retype_in_file(file: &mut ChapterAnalysis, id: &str, new_type: &str) {
    for local in local_ids_of(file, id) {
        if let Some(index) = index_of_local(file, &local) {
            file.entities[index].kind = new_type.to_string();
        }
        fold_collisions(file, &local);
    }
}

fn del(
    chapters: &mut [LoadedChapter],
    remap: &HashMap<String, String>,
    id: &str,
) -> KnowledgeResult<()> {
    let id = resolve_id(remap, id);
    let entities = entity_locations(chapters, &id);
    if !entities.is_empty() {
        for index in chapter_indexes(&entities) {
            del_entity_in_file(&mut chapters[index].file, &id);
        }
        return Ok(());
    }
    let facts = fact_locations(chapters, &id);
    if facts.is_empty() {
        return Err(KnowledgeError::not_found(format!("item {id} not found")));
    }
    for (chapter, index) in facts.into_iter().rev() {
        chapters[chapter].file.facts.remove(index);
    }
    Ok(())
}

fn del_entity_in_file(file: &mut ChapterAnalysis, id: &str) {
    let locals = local_ids_of(file, id);
    file.entities.retain(|entity| !locals.contains(&entity.id));
    file.facts.retain(|fact| {
        !locals.contains(&fact.subject)
            && !fact
                .object
                .as_ref()
                .is_some_and(|object| locals.contains(object))
    });
}

struct MergePlan {
    sources: Vec<String>,
    target: String,
    name: String,
    kind: String,
}

fn merge_entities(
    chapters: &mut [LoadedChapter],
    remap: &mut HashMap<String, String>,
    sources: &[String],
    target: &str,
) -> KnowledgeResult<()> {
    let target = resolve_id(remap, target);
    let mut resolved: Vec<String> = Vec::new();
    for source in sources {
        let id = resolve_id(remap, source);
        if id != target && !resolved.contains(&id) {
            resolved.push(id);
        }
    }
    if resolved.is_empty() {
        return Err(KnowledgeError::invalid("merge needs at least one source"));
    }
    let target_locations = existing_entity(chapters, &target)?;
    let mut affected = Vec::new();
    for source in &resolved {
        affected.extend(existing_entity(chapters, source)?);
    }
    let first = entity_at(chapters, target_locations[0]);
    let plan = MergePlan {
        sources: resolved,
        target,
        name: first.name.clone(),
        kind: first.kind.clone(),
    };
    check_same_type(chapters, &affected, &plan.kind)?;
    let before = fact_refs(chapters);
    for index in chapter_indexes(&affected) {
        merge_in_file(&mut chapters[index].file, &plan);
    }
    let moves: Vec<(String, String)> = plan
        .sources
        .iter()
        .map(|source| (source.clone(), plan.target.clone()))
        .collect();
    record_moves(chapters, remap, &before, &moves);
    Ok(())
}

fn check_same_type(
    chapters: &[LoadedChapter],
    locations: &[(usize, usize)],
    kind: &str,
) -> KnowledgeResult<()> {
    if locations
        .iter()
        .any(|location| entity_at(chapters, *location).kind != kind)
    {
        return Err(KnowledgeError::invalid("merged entities must share a type"));
    }
    Ok(())
}

fn merge_in_file(file: &mut ChapterAnalysis, plan: &MergePlan) {
    let mut targets = local_ids_of(file, &plan.target).into_iter();
    let mut keep = targets.next();
    for extra in targets {
        fold_locals(file, keep.as_deref(), &extra);
    }
    for source in &plan.sources {
        for local in local_ids_of(file, source) {
            match &keep {
                Some(_) => fold_locals(file, keep.as_deref(), &local),
                None => {
                    rename_entry(file, &local, plan);
                    keep = Some(local);
                }
            }
        }
    }
}

fn fold_locals(file: &mut ChapterAnalysis, keep: Option<&str>, dropped: &str) {
    let positions = keep
        .and_then(|local| index_of_local(file, local))
        .zip(index_of_local(file, dropped));
    if let Some((keep_index, drop_index)) = positions {
        fold_entity(file, keep_index, drop_index);
    }
}

fn rename_entry(file: &mut ChapterAnalysis, local: &str, plan: &MergePlan) {
    if let Some(index) = index_of_local(file, local) {
        file.entities[index].name = plan.name.clone();
        file.entities[index].kind = plan.kind.clone();
    }
}

struct FactChange<'a> {
    pred: Option<&'a str>,
    subject: Option<&'a str>,
    object: Option<&'a str>,
}

fn predicate(key: &str) -> Option<&'static PredicateDef> {
    Ontology::get()
        .predicates
        .iter()
        .find(|item| item.key == key)
}

fn change_fact(
    chapters: &mut [LoadedChapter],
    remap: &mut HashMap<String, String>,
    id: &str,
    change: FactChange<'_>,
) -> KnowledgeResult<()> {
    let id = resolve_id(remap, id);
    let all = fact_refs(chapters);
    let hits: Vec<&FactRef> = all.iter().filter(|item| item.id == id).collect();
    let Some(current) = hits.first() else {
        return Err(KnowledgeError::not_found(format!("fact {id} not found")));
    };
    let pred = checked_pred(current, &change)?;
    let indexes = chapter_indexes(&locations_of(&hits));
    let subject = checked_ref(chapters, remap, &indexes, change.subject, "subject")?;
    let object = checked_ref(chapters, remap, &indexes, change.object, "object")?;
    let new_id = fact_id(
        &pred,
        subject.as_deref().unwrap_or(&current.subject),
        object.as_deref().or(current.object.as_deref()),
    );
    let targets = FactTargets {
        pred: change.pred.map(str::to_string),
        subject,
        object,
    };
    for hit in &hits {
        update_fact(&mut chapters[hit.chapter].file, hit.index, &targets);
    }
    for index in &indexes {
        tidy_facts(&mut chapters[*index].file);
    }
    if new_id != id && !fact_locations(chapters, &new_id).is_empty() {
        record_remap(remap, &id, &new_id);
    }
    Ok(())
}

fn locations_of(hits: &[&FactRef]) -> Vec<(usize, usize)> {
    hits.iter().map(|hit| (hit.chapter, hit.index)).collect()
}

fn checked_pred(current: &FactRef, change: &FactChange<'_>) -> KnowledgeResult<String> {
    if change.pred.is_none() && change.subject.is_none() && change.object.is_none() {
        return Err(KnowledgeError::invalid("fact edit changes nothing"));
    }
    let old = predicate(&current.pred);
    let new = match change.pred {
        Some(key) => predicate(key)
            .ok_or_else(|| KnowledgeError::invalid(format!("unknown predicate {key}")))?,
        None => old.ok_or_else(|| KnowledgeError::invalid("unknown predicate"))?,
    };
    if old.is_some_and(|item| item.kind != new.kind) {
        return Err(KnowledgeError::invalid("predicate kind cannot change"));
    }
    if change.object.is_some() && new.kind == PredicateKind::Scalar {
        return Err(KnowledgeError::invalid("a scalar fact has no object"));
    }
    Ok(new.key.clone())
}

fn checked_ref(
    chapters: &[LoadedChapter],
    remap: &HashMap<String, String>,
    indexes: &[usize],
    given: Option<&str>,
    role: &str,
) -> KnowledgeResult<Option<String>> {
    let Some(given) = given else {
        return Ok(None);
    };
    let id = resolve_id(remap, given);
    existing_entity(chapters, &id)?;
    let missing: Vec<usize> = indexes
        .iter()
        .copied()
        .filter(|index| local_of(&chapters[*index].file, &id).is_none())
        .collect();
    if !missing.is_empty() {
        let detail = format!(
            "{role} not found in chapters {}",
            seq_list(chapters, &missing)
        );
        return Err(error(KnowledgeErrorCode::RefNotFound, detail));
    }
    Ok(Some(id))
}

fn local_of(file: &ChapterAnalysis, id: &str) -> Option<String> {
    local_ids_of(file, id).into_iter().next()
}

struct FactTargets {
    pred: Option<String>,
    subject: Option<String>,
    object: Option<String>,
}

fn update_fact(file: &mut ChapterAnalysis, index: usize, targets: &FactTargets) {
    let subject = targets.subject.as_deref().and_then(|id| local_of(file, id));
    let object = targets.object.as_deref().and_then(|id| local_of(file, id));
    let fact = &mut file.facts[index];
    if let Some(pred) = &targets.pred {
        fact.pred = pred.clone();
    }
    if let Some(subject) = subject {
        fact.subject = subject;
    }
    if let Some(object) = object {
        fact.object = Some(object);
    }
}

fn entity_index(file: &ChapterAnalysis, id: &str) -> Option<usize> {
    file.entities
        .iter()
        .position(|entity| entity_id(&entity.kind, &entity.name) == id)
}

fn chapter_position(chapters: &[LoadedChapter], seq: i64) -> Option<usize> {
    chapters.iter().position(|chapter| chapter.seq == seq)
}

fn ordered_indexes(chapters: &[LoadedChapter], locations: &[(usize, usize)]) -> Vec<usize> {
    let mut indexes: Vec<usize> = locations.iter().map(|(chapter, _)| *chapter).collect();
    indexes.sort_unstable();
    indexes.dedup();
    indexes.sort_by_key(|index| chapters[*index].seq);
    indexes
}

fn persona_locations(chapters: &[LoadedChapter], id: &str) -> KnowledgeResult<Vec<(usize, usize)>> {
    let locations = entity_locations(chapters, id);
    let Some((chapter, position)) = locations.first() else {
        return Err(KnowledgeError::not_found(format!("entity {id} not found")));
    };
    if chapters[*chapter].file.entities[*position].kind != PERSONA {
        return Err(KnowledgeError::invalid("only a persona has this property"));
    }
    Ok(locations)
}

fn add_names(target: &mut Vec<String>, extra: &[String]) {
    let mut seen: HashSet<String> = target.iter().map(|value| norm(value)).collect();
    for value in extra {
        let value = value.trim();
        if seen.insert(norm(value)) && !value.is_empty() {
            target.push(value.to_string());
        }
    }
}

fn clean_names(values: &[String]) -> Vec<String> {
    let mut cleaned = Vec::new();
    add_names(&mut cleaned, values);
    cleaned
}

fn add_evidence(target: &mut Vec<AnalysisEvidence>, items: &[AnalysisEvidence]) {
    let mut seen: HashSet<(usize, String)> =
        target.iter().map(|item| (item.p, norm(&item.q))).collect();
    for item in items {
        if seen.insert((item.p, norm(&item.q))) {
            target.push(item.clone());
        }
    }
}

fn group_evidence(chapters: &[LoadedChapter], refs: &[EvidenceRef]) -> KnowledgeResult<Grouped> {
    let mut groups: Grouped = Vec::new();
    let mut unknown: Vec<String> = Vec::new();
    let mut invalid: Vec<String> = Vec::new();
    for item in refs {
        let Some(index) = chapter_position(chapters, item.chapter) else {
            unknown.push(item.chapter.to_string());
            continue;
        };
        let valid = chapters[index]
            .text
            .as_deref()
            .is_some_and(|text| contains(text, item.p, &item.q));
        if !valid {
            invalid.push(format!("chapter {} paragraph {}", item.chapter, item.p));
            continue;
        }
        let evidence = AnalysisEvidence {
            p: item.p,
            q: item.q.clone(),
        };
        match groups.iter_mut().find(|group| group.0 == index) {
            Some(group) => group.1.push(evidence),
            None => groups.push((index, vec![evidence])),
        }
    }
    if !unknown.is_empty() {
        let detail = format!("chapters not analyzed: {}", unknown.join(", "));
        return Err(KnowledgeError::not_found(detail));
    }
    if !invalid.is_empty() {
        let detail = format!("quote not found in {}", invalid.join(", "));
        return Err(error(KnowledgeErrorCode::EvidenceInvalid, detail));
    }
    Ok(groups)
}

fn merged_entity(chapters: &[LoadedChapter], id: &str) -> KnowledgeResult<KnowledgeEntity> {
    merge(KnowledgeLang::Src, chapters)
        .items
        .into_iter()
        .find_map(|item| match item {
            KnowledgeItem::Entity(entity) if entity.id == id => Some(entity),
            _ => None,
        })
        .ok_or_else(|| KnowledgeError::not_found(format!("entity {id} not found")))
}

fn upsert_entity(file: &mut ChapterAnalysis, kind: &str, name: &str) -> usize {
    let id = entity_id(kind, name);
    if let Some(position) = entity_index(file, &id) {
        return position;
    }
    file.entities.push(AnalysisEntity {
        id: next_local_id(file, 'E'),
        kind: kind.to_string(),
        name: name.to_string(),
        titles: Vec::new(),
        aliases: Vec::new(),
        ev: Vec::new(),
    });
    file.entities.len() - 1
}

fn upsert_fact(
    file: &mut ChapterAnalysis,
    pred: &str,
    subject: String,
    object: Option<String>,
) -> usize {
    let found = file
        .facts
        .iter()
        .position(|fact| fact.pred == pred && fact.subject == subject && fact.object == object);
    if let Some(position) = found {
        return position;
    }
    file.facts.push(AnalysisFact {
        id: next_local_id(file, 'F'),
        pred: pred.to_string(),
        subject,
        object,
        ev: Vec::new(),
    });
    file.facts.len() - 1
}

fn ensure_entity(chapters: &mut [LoadedChapter], index: usize, id: &str) -> KnowledgeResult<usize> {
    if let Some(position) = entity_index(&chapters[index].file, id) {
        return Ok(position);
    }
    let merged = merged_entity(chapters, id)?;
    Ok(upsert_entity(
        &mut chapters[index].file,
        &merged.entity_type,
        &merged.name,
    ))
}

fn ensure_fact(
    chapters: &mut [LoadedChapter],
    index: usize,
    key: &FactKey,
) -> KnowledgeResult<usize> {
    let subject = ensure_entity(chapters, index, &key.subject)?;
    let object = match &key.object {
        Some(id) => Some(ensure_entity(chapters, index, id)?),
        None => None,
    };
    let file = &mut chapters[index].file;
    let subject = file.entities[subject].id.clone();
    let object = object.map(|position| file.entities[position].id.clone());
    Ok(upsert_fact(file, &key.pred, subject, object))
}

fn find_fact(file: &ChapterAnalysis, key: &FactKey) -> Option<usize> {
    let subject = entity_index(file, &key.subject).map(|position| &file.entities[position].id)?;
    let object = match &key.object {
        Some(id) => Some(entity_index(file, id).map(|position| &file.entities[position].id)?),
        None => None,
    };
    file.facts.iter().position(|fact| {
        fact.pred == key.pred && &fact.subject == subject && fact.object.as_ref() == object
    })
}

fn find_slot(file: &ChapterAnalysis, target: &Target) -> Option<Slot> {
    match target {
        Target::Entity(id) => entity_index(file, id).map(Slot::Entity),
        Target::Fact(key) => find_fact(file, key).map(Slot::Fact),
    }
}

fn materialize(
    chapters: &mut [LoadedChapter],
    index: usize,
    target: &Target,
) -> KnowledgeResult<Slot> {
    match target {
        Target::Entity(id) => Ok(Slot::Entity(ensure_entity(chapters, index, id)?)),
        Target::Fact(key) => Ok(Slot::Fact(ensure_fact(chapters, index, key)?)),
    }
}

fn slot_ev(file: &mut ChapterAnalysis, slot: Slot) -> &mut Vec<AnalysisEvidence> {
    match slot {
        Slot::Entity(position) => &mut file.entities[position].ev,
        Slot::Fact(position) => &mut file.facts[position].ev,
    }
}

fn props(
    chapters: &mut [LoadedChapter],
    remap: &HashMap<String, String>,
    id: &str,
    titles: Option<&[String]>,
    aliases: Option<&[String]>,
) -> KnowledgeResult<()> {
    if titles.is_none() && aliases.is_none() {
        return Err(KnowledgeError::invalid("props needs titles or aliases"));
    }
    let id = resolve_id(remap, id);
    let locations = persona_locations(chapters, &id)?;
    let indexes = ordered_indexes(chapters, &locations);
    if let Some(values) = titles {
        set_list(chapters, &indexes, &id, Prop::Titles, values)?;
    }
    if let Some(values) = aliases {
        set_list(chapters, &indexes, &id, Prop::Aliases, values)?;
    }
    Ok(())
}

fn set_list(
    chapters: &mut [LoadedChapter],
    indexes: &[usize],
    id: &str,
    prop: Prop,
    wanted: &[String],
) -> KnowledgeResult<()> {
    let wanted = clean_names(wanted);
    let keys: HashSet<String> = wanted.iter().map(|value| norm(value)).collect();
    let current = current_keys(chapters, indexes, id, prop);
    for index in indexes {
        prune_list(&mut chapters[*index].file, id, prop, &keys);
    }
    for value in wanted
        .iter()
        .filter(|value| !current.contains(&norm(value)))
    {
        add_value(chapters, indexes, id, prop, value)?;
    }
    Ok(())
}

fn current_keys(
    chapters: &[LoadedChapter],
    indexes: &[usize],
    id: &str,
    prop: Prop,
) -> HashSet<String> {
    let mut keys = HashSet::new();
    for index in indexes {
        for entity in &chapters[*index].file.entities {
            if entity_id(&entity.kind, &entity.name) == id {
                keys.extend(prop.list(entity).iter().map(|value| norm(value)));
            }
        }
    }
    keys
}

fn prune_list(file: &mut ChapterAnalysis, id: &str, prop: Prop, keys: &HashSet<String>) {
    for entity in &mut file.entities {
        if entity_id(&entity.kind, &entity.name) == id {
            prop.list_mut(entity)
                .retain(|value| keys.contains(&norm(value)));
        }
    }
}

fn add_value(
    chapters: &mut [LoadedChapter],
    indexes: &[usize],
    id: &str,
    prop: Prop,
    value: &str,
) -> KnowledgeResult<()> {
    let found = indexes
        .iter()
        .copied()
        .find(|index| text_has(&chapters[*index].text, value));
    let Some(index) = found else {
        let detail =
            format!("{value} not found in the text of the chapters containing the persona");
        return Err(error(KnowledgeErrorCode::TextNotFound, detail));
    };
    let file = &mut chapters[index].file;
    if let Some(position) = entity_index(file, id) {
        prop.list_mut(&mut file.entities[position])
            .push(value.to_string());
    }
    Ok(())
}

fn target_of(chapters: &[LoadedChapter], id: &str) -> KnowledgeResult<Target> {
    if !entity_locations(chapters, id).is_empty() {
        return Ok(Target::Entity(id.to_string()));
    }
    fact_refs(chapters)
        .into_iter()
        .find(|item| item.id == id)
        .map(|item| {
            Target::Fact(FactKey {
                pred: item.pred,
                subject: item.subject,
                object: item.object,
            })
        })
        .ok_or_else(|| KnowledgeError::not_found(format!("item {id} not found")))
}

fn evidence(
    chapters: &mut [LoadedChapter],
    remap: &HashMap<String, String>,
    id: &str,
    add: &[EvidenceRef],
    remove: &[EvidenceRef],
) -> KnowledgeResult<()> {
    if add.is_empty() && remove.is_empty() {
        return Err(KnowledgeError::invalid("evidence needs add or remove"));
    }
    let id = resolve_id(remap, id);
    let target = target_of(chapters, &id)?;
    for item in remove {
        remove_ref(chapters, &target, item)?;
    }
    for (index, items) in group_evidence(chapters, add)? {
        let slot = materialize(chapters, index, &target)?;
        add_evidence(slot_ev(&mut chapters[index].file, slot), &items);
    }
    Ok(())
}

fn ref_missing(item: &EvidenceRef) -> KnowledgeError {
    KnowledgeError::not_found(format!(
        "evidence not found at chapter {} paragraph {}",
        item.chapter, item.p
    ))
}

fn remove_ref(
    chapters: &mut [LoadedChapter],
    target: &Target,
    item: &EvidenceRef,
) -> KnowledgeResult<()> {
    let index = chapter_position(chapters, item.chapter).ok_or_else(|| ref_missing(item))?;
    let file = &mut chapters[index].file;
    let slot = find_slot(file, target).ok_or_else(|| ref_missing(item))?;
    let list = slot_ev(file, slot);
    let key = norm(&item.q);
    let position = list
        .iter()
        .position(|entry| entry.p == item.p && norm(&entry.q) == key)
        .ok_or_else(|| ref_missing(item))?;
    list.remove(position);
    Ok(())
}

fn check_new_entity<'a>(new: &NewEntity<'a>) -> KnowledgeResult<&'a str> {
    if new.ev.is_empty() {
        return Err(KnowledgeError::invalid("an entity needs evidence"));
    }
    if !Ontology::get()
        .types
        .iter()
        .any(|item| item.key == new.entity_type)
    {
        let detail = format!("unknown type {}", new.entity_type);
        return Err(KnowledgeError::invalid(detail));
    }
    let name = new.name.trim();
    if name.is_empty() {
        return Err(KnowledgeError::invalid("name must not be empty"));
    }
    if new.entity_type != PERSONA && !(new.titles.is_empty() && new.aliases.is_empty()) {
        return Err(KnowledgeError::invalid(
            "only a persona has titles or aliases",
        ));
    }
    Ok(name)
}

fn name_is_verified(kind: &str) -> bool {
    kind != PERSONA && kind != CHARACTER
}

fn check_name_in_text(
    chapters: &[LoadedChapter],
    groups: &Grouped,
    kind: &str,
    name: &str,
) -> KnowledgeResult<()> {
    if !name_is_verified(kind) {
        return Ok(());
    }
    let missing: Vec<usize> = groups
        .iter()
        .map(|group| group.0)
        .filter(|index| !text_has(&chapters[*index].text, name))
        .collect();
    if missing.is_empty() {
        return Ok(());
    }
    let detail = format!(
        "name not found in chapters {}",
        seq_list(chapters, &missing)
    );
    Err(error(KnowledgeErrorCode::TextNotFound, detail))
}

fn add_entity(
    chapters: &mut [LoadedChapter],
    remap: &mut HashMap<String, String>,
    new: NewEntity<'_>,
) -> KnowledgeResult<()> {
    let name = check_new_entity(&new)?;
    let groups = group_evidence(chapters, new.ev)?;
    check_name_in_text(chapters, &groups, new.entity_type, name)?;
    for (index, items) in &groups {
        write_entity(&mut chapters[*index].file, &new, name, items);
    }
    record_remap(remap, new.reference, &entity_id(new.entity_type, name));
    Ok(())
}

fn write_entity(
    file: &mut ChapterAnalysis,
    new: &NewEntity<'_>,
    name: &str,
    items: &[AnalysisEvidence],
) {
    let position = upsert_entity(file, new.entity_type, name);
    let entity = &mut file.entities[position];
    add_evidence(&mut entity.ev, items);
    if new.entity_type == PERSONA {
        add_names(&mut entity.titles, new.titles);
        add_names(&mut entity.aliases, new.aliases);
    }
}

fn check_new_fact(new: &NewFact<'_>) -> KnowledgeResult<()> {
    if new.ev.is_empty() {
        return Err(KnowledgeError::invalid("a fact needs evidence"));
    }
    let Some(def) = predicate(new.pred) else {
        let detail = format!("unknown predicate {}", new.pred);
        return Err(KnowledgeError::invalid(detail));
    };
    match (def.kind, new.object) {
        (PredicateKind::Scalar, Some(_)) => {
            Err(KnowledgeError::invalid("a scalar fact has no object"))
        }
        (PredicateKind::Relationship, None) => {
            Err(KnowledgeError::invalid("a relationship needs an object"))
        }
        _ => Ok(()),
    }
}

fn check_fact_refs(chapters: &[LoadedChapter], key: &FactKey) -> KnowledgeResult<()> {
    for id in std::iter::once(&key.subject).chain(key.object.iter()) {
        if entity_locations(chapters, id).is_empty() {
            return Err(KnowledgeError::not_found(format!("entity {id} not found")));
        }
    }
    if key.object.as_deref() == Some(key.subject.as_str()) {
        return Err(KnowledgeError::invalid(
            "a fact cannot link an entity to itself",
        ));
    }
    Ok(())
}

fn add_fact(
    chapters: &mut [LoadedChapter],
    remap: &mut HashMap<String, String>,
    new: NewFact<'_>,
) -> KnowledgeResult<()> {
    check_new_fact(&new)?;
    let key = FactKey {
        pred: new.pred.to_string(),
        subject: resolve_id(remap, new.subject),
        object: new.object.map(|id| resolve_id(remap, id)),
    };
    check_fact_refs(chapters, &key)?;
    for (index, items) in group_evidence(chapters, new.ev)? {
        let position = ensure_fact(chapters, index, &key)?;
        let file = &mut chapters[index].file;
        add_evidence(&mut file.facts[position].ev, &items);
        tidy_facts(file);
    }
    let id = fact_id(&key.pred, &key.subject, key.object.as_deref());
    record_remap(remap, new.reference, &id);
    Ok(())
}

fn character(
    chapters: &mut [LoadedChapter],
    remap: &HashMap<String, String>,
    persona: &str,
) -> KnowledgeResult<()> {
    let id = resolve_id(remap, persona);
    let locations = persona_locations(chapters, &id)?;
    let linked = fact_refs(chapters)
        .iter()
        .any(|item| item.pred == PERSONA_OF && item.subject == id);
    if linked {
        return Err(KnowledgeError::invalid(
            "the persona already has a character",
        ));
    }
    for (index, position) in locations {
        link_character(chapters, index, position, &id)?;
    }
    Ok(())
}

fn link_character(
    chapters: &mut [LoadedChapter],
    index: usize,
    position: usize,
    id: &str,
) -> KnowledgeResult<()> {
    let persona = chapters[index].file.entities[position].clone();
    let file = &mut chapters[index].file;
    let character = upsert_entity(file, CHARACTER, &persona.name);
    add_evidence(&mut file.entities[character].ev, &persona.ev);
    let key = FactKey {
        pred: PERSONA_OF.to_string(),
        subject: id.to_string(),
        object: Some(entity_id(CHARACTER, &persona.name)),
    };
    let fact = ensure_fact(chapters, index, &key)?;
    add_evidence(&mut chapters[index].file.facts[fact].ev, &persona.ev);
    Ok(())
}
