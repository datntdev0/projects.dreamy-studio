use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::mcp::sources::ProjectDetailSource;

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
