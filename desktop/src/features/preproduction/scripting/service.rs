use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::progress::exporter_progress;
use crate::features::preproduction::scripting::candidates::KB_KIND;
use crate::features::preproduction::scripting::candidates::same_name;
use crate::features::preproduction::scripting::chapters::derives_chapters;
use crate::features::preproduction::scripting::chapters::project_chapters;
use crate::features::preproduction::scripting::files::ScriptFiles;
use crate::features::preproduction::scripting::files::require_unit_id;
use crate::features::preproduction::scripting::models::CastCandidate;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptFile;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::models::UnitBody;
use crate::features::preproduction::scripting::models::UnitHead;
use crate::features::preproduction::scripting::progress::module_states;
use crate::features::preproduction::scripting::review::assign_block_ids;
use crate::features::production::audiobook::files::AudiobookFiles;
use crate::features::production::storybook::progress::storybook_progress;
use crate::features::production::storybook::service::read_lookbook;
use crate::features::production::storybook::service::storybook_chapters;
use crate::features::project::models::ProjectModuleState;
use crate::features::project::models::ProjectSummary;
use crate::features::project::service::ProjectWorkspace;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use chrono::SecondsFormat;
use chrono::Utc;
use std::collections::BTreeSet;
use std::collections::HashSet;
use std::path::Path;

const NO_SCRIPT: &str = "this project has no script yet";
pub(super) const EXTRA_KIND: &str = "extra";
const CAST_ID_PREFIX: &str = "spk";

#[derive(Debug, Clone)]
pub struct ScriptingWorkspace {
    pub(super) projects: ProjectWorkspace,
}

impl ScriptingWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn get(&self, project_id: i64) -> AppResult<Option<Script>> {
        self.projects
            .with_project(project_id, |_, dir| read_script(&ScriptFiles::new(dir)))
    }

    pub fn delete(&self, project_id: i64) -> AppResult<()> {
        self.projects
            .with_project(project_id, |_, dir| ScriptFiles::new(dir).delete())
    }

    pub fn create_if_missing(&self, project_id: i64, script: Script) -> AppResult<Script> {
        self.projects
            .with_project(project_id, |_, dir| create_script(dir, script))
    }

    pub fn save(&self, project_id: i64, script: Script) -> AppResult<()> {
        self.projects
            .with_project(project_id, |_, dir| write_script(dir, script))
    }

    pub fn unit_save(&self, project_id: i64, unit: ScriptUnit) -> AppResult<ScriptUnit> {
        self.projects
            .with_project(project_id, |_, dir| save_unit(dir, unit))
    }

    pub fn unit_apply(
        &self,
        project_id: i64,
        unit_id: &str,
        blocks: Vec<ScriptBlock>,
    ) -> AppResult<ScriptUnit> {
        let root = self.projects.dir().to_path_buf();
        self.projects.with_project(project_id, |project, dir| {
            apply_unit(&root, project, dir, unit_id, blocks)
        })
    }

    pub fn cast_add(&self, project_id: i64, name: &str) -> AppResult<Vec<CastMember>> {
        self.projects.with_project(project_id, |_, dir| {
            update_cast(dir, |cast| add_member(cast, name))
        })
    }

    pub fn cast_rename(&self, project_id: i64, id: &str, name: &str) -> AppResult<Vec<CastMember>> {
        self.projects.with_project(project_id, |_, dir| {
            update_cast(dir, |cast| rename_member(cast, id, name))
        })
    }

    pub fn cast_remove(&self, project_id: i64, id: &str) -> AppResult<Vec<CastMember>> {
        self.projects
            .with_project(project_id, |_, dir| remove_member(dir, id))
    }

    pub fn cast_import(
        &self,
        project_id: i64,
        candidates: Vec<CastCandidate>,
    ) -> AppResult<Vec<CastMember>> {
        self.projects.with_project(project_id, |_, dir| {
            update_cast(dir, |cast| import_members(cast, candidates))
        })
    }

    pub fn modules(&self, project_id: i64) -> AppResult<Vec<ProjectModuleState>> {
        let root = self.projects.dir().to_path_buf();
        self.projects.with_project(project_id, |project, dir| {
            let chapters = project_chapters(&root, project)?;
            let script = read_script(&ScriptFiles::new(dir))?;
            let book = AudiobookFiles::new(dir).read_book()?.unwrap_or_default();
            let lookbook = read_lookbook(dir)?;
            let mut states = module_states(&chapters, script.as_ref(), &book, &lookbook);
            if script.is_some() {
                let chapters = storybook_chapters(&root, project, dir, &lookbook)?;
                states.push(storybook_progress(&chapters));
            }
            states.push(exporter_progress(&ExporterFiles::new(dir))?);
            states.retain(|state| project.modules.contains(&state.id));
            Ok(states)
        })
    }
}

fn read_script(files: &ScriptFiles) -> AppResult<Option<Script>> {
    let Some(stored) = files.read_script()? else {
        return Ok(None);
    };
    let mut units = Vec::with_capacity(stored.units.len());
    for head in stored.units {
        let body = files.read_unit(&head.id)?;
        units.push(ScriptUnit::join(head, body));
    }
    Ok(Some(Script {
        cfg: stored.cfg,
        choose: stored.choose,
        cast: stored.cast,
        units,
        seq: stored.seq,
        useq: stored.useq,
    }))
}

fn create_script(dir: &Path, script: Script) -> AppResult<Script> {
    let files = ScriptFiles::new(dir);
    if files.read_script()?.is_none() {
        let units = persisted_units(script.units);
        unique_ids(&units)?;
        let mut heads = Vec::with_capacity(units.len());
        for unit in units {
            heads.push(write_split(&files, unit)?);
        }
        files.write_script(&ScriptFile {
            cfg: script.cfg,
            choose: script.choose,
            cast: Vec::new(),
            units: heads,
            seq: script.seq,
            useq: script.useq,
        })?;
    }
    read_script(&files)?.ok_or_else(|| AppError::not_found(NO_SCRIPT))
}

fn write_script(dir: &Path, script: Script) -> AppResult<()> {
    let files = ScriptFiles::new(dir);
    let stored = require_script(&files)?;
    let units = persisted_units(script.units);
    unique_ids(&units)?;
    let mut heads = merge_units(&files, &stored.units, units)?;
    if derives_chapters(&stored.cfg, stored.choose) && derives_chapters(&script.cfg, script.choose)
    {
        keep_chapter_heads(&stored.units, &mut heads);
    }
    let keep: BTreeSet<String> = heads.iter().map(|head| head.id.clone()).collect();
    files.write_script(&ScriptFile {
        cfg: script.cfg,
        choose: script.choose,
        cast: stored.cast,
        units: heads,
        seq: stored.seq,
        useq: script.useq,
    })?;
    files.remove_orphans(&keep)
}

fn save_unit(dir: &Path, unit: ScriptUnit) -> AppResult<ScriptUnit> {
    require_unit(&unit)?;
    let files = ScriptFiles::new(dir);
    let mut stored = require_script(&files)?;
    let current = current_body(&files, &stored, &unit.id)?;
    require_unchanged(&unit, &current)?;
    if unit.is_persisted() {
        commit_unit(&files, &mut stored, &known_ids(&current.blocks), unit)
    } else {
        discard_unit(&files, &mut stored, unit)
    }
}

fn apply_unit(
    root: &Path,
    project: &ProjectSummary,
    dir: &Path,
    unit_id: &str,
    blocks: Vec<ScriptBlock>,
) -> AppResult<ScriptUnit> {
    let files = ScriptFiles::new(dir);
    let mut stored = require_script(&files)?;
    let current = existing_unit(root, project, &files, &stored, unit_id)?;
    let known = known_ids(&current.blocks);
    let unit = ScriptUnit {
        blocks: Some(blocks),
        ..current
    };
    commit_unit(&files, &mut stored, &known, unit)
}

fn update_cast(
    dir: &Path,
    change: impl FnOnce(&mut Vec<CastMember>) -> AppResult<()>,
) -> AppResult<Vec<CastMember>> {
    let files = ScriptFiles::new(dir);
    let mut stored = require_script(&files)?;
    change(&mut stored.cast)?;
    files.write_script(&stored)?;
    Ok(stored.cast)
}

fn add_member(cast: &mut Vec<CastMember>, name: &str) -> AppResult<()> {
    let clean = name.trim();
    if clean.is_empty() {
        return Err(AppError::invalid("cast member name is empty"));
    }
    if !cast.iter().any(|member| same_name(&member.name, clean)) {
        let member = CastMember {
            id: new_cast_id(cast),
            name: clean.to_string(),
            kind: EXTRA_KIND.to_string(),
            c: next_color(cast),
        };
        cast.push(member);
    }
    Ok(())
}

fn rename_member(cast: &mut [CastMember], id: &str, name: &str) -> AppResult<()> {
    let clean = name.trim();
    if clean.is_empty() {
        return Err(AppError::invalid("cast member name is empty"));
    }
    let clash = cast
        .iter()
        .any(|member| member.id != id && same_name(&member.name, clean));
    if !clash && let Some(member) = cast.iter_mut().find(|member| member.id == id) {
        member.name = clean.to_string();
    }
    Ok(())
}

fn remove_member(dir: &Path, id: &str) -> AppResult<Vec<CastMember>> {
    let files = ScriptFiles::new(dir);
    let mut stored = require_script(&files)?;
    if !speaks_in_units(&files, &stored, id)? {
        stored.cast.retain(|member| member.id != id);
        files.write_script(&stored)?;
    }
    Ok(stored.cast)
}

fn import_members(cast: &mut Vec<CastMember>, candidates: Vec<CastCandidate>) -> AppResult<()> {
    for candidate in candidates {
        let name = candidate.name.trim();
        let taken = cast
            .iter()
            .any(|member| member.id == candidate.id || same_name(&member.name, name));
        if !name.is_empty() && !taken {
            let member = CastMember {
                id: candidate.id.clone(),
                name: name.to_string(),
                kind: KB_KIND.to_string(),
                c: next_color(cast),
            };
            cast.push(member);
        }
    }
    Ok(())
}

fn speaks_in_units(files: &ScriptFiles, stored: &ScriptFile, id: &str) -> AppResult<bool> {
    for head in &stored.units {
        let blocks = files.read_unit(&head.id)?.blocks;
        if blocks.iter().flatten().any(|block| block.who == id) {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(super) fn next_color(cast: &[CastMember]) -> i64 {
    cast.iter()
        .map(|member| member.c)
        .max()
        .map_or(0, |max| max + 1)
}

pub(super) fn new_cast_id(cast: &[CastMember]) -> String {
    let mut id = format!("{CAST_ID_PREFIX}{:x}", Utc::now().timestamp_millis());
    while cast.iter().any(|member| member.id == id) {
        id.push('x');
    }
    id
}

pub(super) fn commit_unit(
    files: &ScriptFiles,
    stored: &mut ScriptFile,
    known: &HashSet<String>,
    mut unit: ScriptUnit,
) -> AppResult<ScriptUnit> {
    if let Some(blocks) = unit.blocks.as_mut() {
        stored.seq = assign_block_ids(blocks, known, stored.seq);
    }
    unit.updated = now_stamp();
    let head = write_split(files, unit.clone())?;
    upsert_head(&mut stored.units, head);
    files.write_script(stored)?;
    Ok(unit)
}

fn discard_unit(
    files: &ScriptFiles,
    stored: &mut ScriptFile,
    unit: ScriptUnit,
) -> AppResult<ScriptUnit> {
    files.remove_unit(&unit.id)?;
    stored.units.retain(|head| head.id != unit.id);
    files.write_script(stored)?;
    Ok(unit)
}

fn write_split(files: &ScriptFiles, unit: ScriptUnit) -> AppResult<UnitHead> {
    let (head, body) = unit.split();
    files.write_unit(&head.id, &body)?;
    Ok(head)
}

fn merge_units(
    files: &ScriptFiles,
    disk: &[UnitHead],
    units: Vec<ScriptUnit>,
) -> AppResult<Vec<UnitHead>> {
    let mut heads = Vec::with_capacity(units.len());
    for unit in units {
        heads.push(merged_head(files, disk, unit)?);
    }
    Ok(heads)
}

fn merged_head(files: &ScriptFiles, disk: &[UnitHead], unit: ScriptUnit) -> AppResult<UnitHead> {
    let Some(head) = disk.iter().find(|head| head.id == unit.id) else {
        return write_split(files, unit);
    };
    if files.read_unit(&head.id)?.updated > unit.updated {
        Ok(head.clone())
    } else {
        write_split(files, unit)
    }
}

fn keep_chapter_heads(disk: &[UnitHead], heads: &mut Vec<UnitHead>) {
    let missing: Vec<UnitHead> = disk
        .iter()
        .filter(|head| head.chapter_id.is_some() && !heads.iter().any(|kept| kept.id == head.id))
        .cloned()
        .collect();
    heads.extend(missing);
}

fn persisted_units(units: Vec<ScriptUnit>) -> Vec<ScriptUnit> {
    units.into_iter().filter(ScriptUnit::is_persisted).collect()
}

fn known_ids(blocks: &Option<Vec<ScriptBlock>>) -> HashSet<String> {
    blocks
        .iter()
        .flatten()
        .map(|block| block.id.clone())
        .collect()
}

fn current_body(files: &ScriptFiles, stored: &ScriptFile, unit_id: &str) -> AppResult<UnitBody> {
    if stored.units.iter().any(|head| head.id == unit_id) {
        files.read_unit(unit_id)
    } else {
        Ok(UnitBody::default())
    }
}

pub(super) fn existing_unit(
    root: &Path,
    project: &ProjectSummary,
    files: &ScriptFiles,
    stored: &ScriptFile,
    unit_id: &str,
) -> AppResult<ScriptUnit> {
    require_unit_id(unit_id)?;
    if let Some(head) = stored.units.iter().find(|head| head.id == unit_id) {
        return Ok(ScriptUnit::join(head.clone(), files.read_unit(unit_id)?));
    }
    require_chapter(root, project, stored, unit_id)?;
    Ok(ScriptUnit {
        id: unit_id.to_string(),
        chapter_id: Some(unit_id.to_string()),
        ..ScriptUnit::default()
    })
}

fn require_chapter(
    root: &Path,
    project: &ProjectSummary,
    stored: &ScriptFile,
    unit_id: &str,
) -> AppResult<()> {
    let found = derives_chapters(&stored.cfg, stored.choose)
        && project_chapters(root, project)?
            .iter()
            .any(|chapter| chapter.id == unit_id);
    if found {
        Ok(())
    } else {
        Err(AppError::not_found(format!(
            "unit {unit_id} not found in project {}",
            project.id
        )))
    }
}

fn require_unchanged(unit: &ScriptUnit, current: &UnitBody) -> AppResult<()> {
    if unit.updated == current.updated {
        Ok(())
    } else {
        Err(AppError::invalid(format!(
            "unit {} changed since it was read; reload before saving",
            unit.id
        )))
    }
}

fn now_stamp() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn upsert_head(heads: &mut Vec<UnitHead>, head: UnitHead) {
    match heads.iter_mut().find(|stored| stored.id == head.id) {
        Some(stored) => *stored = head,
        None => heads.push(head),
    }
}

fn require_unit(unit: &ScriptUnit) -> AppResult<()> {
    require_unit_id(&unit.id)?;
    match unit.chapter_id.as_deref() {
        Some(chapter_id) if chapter_id != unit.id => Err(AppError::invalid(format!(
            "unit {} must use its chapter id {chapter_id}",
            unit.id
        ))),
        _ => Ok(()),
    }
}

pub(super) fn require_script(files: &ScriptFiles) -> AppResult<ScriptFile> {
    files
        .read_script()?
        .ok_or_else(|| AppError::not_found(NO_SCRIPT))
}

fn unique_ids(units: &[ScriptUnit]) -> AppResult<()> {
    let mut seen = BTreeSet::new();
    for unit in units {
        require_unit(unit)?;
        if !seen.insert(unit.id.as_str()) {
            return Err(AppError::invalid(format!(
                "unit id {} is duplicated",
                unit.id
            )));
        }
    }
    Ok(())
}
