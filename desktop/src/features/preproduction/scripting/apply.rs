use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::review::BLOCK_PREFIX;
use crate::features::preproduction::scripting::review::fill_ids;
use crate::mcp::sources::ProjectDetailSource;
use chrono::SecondsFormat;
use chrono::Utc;
use std::collections::HashSet;

pub fn stored_script(details: &dyn ProjectDetailSource, project_id: i64) -> Result<Script, String> {
    details
        .script(project_id)?
        .ok_or_else(|| format!("project {project_id} has no script yet"))
}

pub fn script_unit(script: &Script, project_id: i64, unit_id: &str) -> Result<ScriptUnit, String> {
    script
        .units
        .iter()
        .find(|unit| unit.id == unit_id)
        .cloned()
        .ok_or_else(|| format!("unit {unit_id} not found in project {project_id}"))
}

pub fn apply_blocks(
    details: &dyn ProjectDetailSource,
    project_id: i64,
    unit: ScriptUnit,
    seq: i64,
    blocks: Vec<ScriptBlock>,
) -> Result<ScriptUnit, String> {
    let known: HashSet<String> = unit
        .blocks
        .iter()
        .flatten()
        .map(|block| block.id.clone())
        .collect();
    let mut blocks = blocks;
    blocks
        .iter_mut()
        .filter(|block| !known.contains(&block.id))
        .for_each(|block| block.id.clear());
    let seq = fill_ids(&mut blocks, BLOCK_PREFIX, seq);
    let unit = ScriptUnit {
        blocks: Some(blocks),
        updated: now_stamp(),
        ..unit
    };
    details.unit_save(project_id, unit.clone(), seq)?;
    Ok(unit)
}

pub fn apply_to_unit(
    details: &dyn ProjectDetailSource,
    project_id: i64,
    unit_id: &str,
    blocks: Vec<ScriptBlock>,
) -> Result<ScriptUnit, String> {
    let script = stored_script(details, project_id)?;
    let unit = script_unit(&script, project_id, unit_id)?;
    apply_blocks(details, project_id, unit, script.seq, blocks)
}

fn now_stamp() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}
