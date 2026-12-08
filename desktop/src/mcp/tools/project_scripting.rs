use crate::features::preproduction::scripting::apply::script_unit;
use crate::features::preproduction::scripting::apply::stored_script;
use crate::features::preproduction::scripting::diff::ScriptingDiff;
use crate::features::preproduction::scripting::diff::ScriptingProposal;
use crate::features::preproduction::scripting::diff::preview;
use crate::features::preproduction::scripting::diff::scripting_diff;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::Script;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::review::BlockIssue;
use crate::features::preproduction::scripting::review::PROVISIONAL_PREFIX;
use crate::features::preproduction::scripting::review::ReviewBasis;
use crate::features::preproduction::scripting::review::block_template;
use crate::features::preproduction::scripting::review::cast_of;
use crate::features::preproduction::scripting::review::fill_ids;
use crate::features::preproduction::scripting::review::kb_characters;
use crate::features::preproduction::scripting::review::spoken_words;
use crate::features::preproduction::scripting::review::validate_blocks;
use crate::features::project::models::ProjectSummary;
use crate::mcp::contract::ToolEffect;
use crate::mcp::sources::Sources;
use crate::mcp::tools::ToolContext;
use crate::mcp::tools::ToolOutput;
use crate::mcp::tools::helpers::args::block_value;
use crate::mcp::tools::helpers::args::optional_int;
use crate::mcp::tools::helpers::args::optional_str;
use crate::mcp::tools::helpers::args::output;
use crate::mcp::tools::helpers::args::required_blocks;
use crate::mcp::tools::helpers::args::required_int;
use crate::mcp::tools::helpers::args::required_str;
use crate::mcp::tools::helpers::paging::next_position;
use crate::mcp::tools::helpers::paging::page_bounds;
use crate::mcp::tools::helpers::scope::find_project;
use serde_json::Map;
use serde_json::Value;
use serde_json::json;

const TRANSLATION_KIND: &str = "translation";
const SOURCE_LANG: &str = "src";
const ENGLISH: &str = "EN";
const VIETNAMESE: &str = "VI";
const KEPT_FIELDS: [&str; 2] = ["id", "type"];

struct UnitScope {
    project: ProjectSummary,
    script: Script,
    unit: ScriptUnit,
    cast: Vec<CastMember>,
}

struct Submission {
    scope: UnitScope,
    current: Vec<ScriptBlock>,
    blocks: Vec<ScriptBlock>,
    issues: Vec<BlockIssue>,
}

pub(super) fn read_project_scripting(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    if optional_str(args, "unitId")?.is_some() {
        return read_unit(args, ctx, sources);
    }
    let (project, script) = project_script(args, ctx, sources)?;
    let from = optional_int(args, "from")?;
    let to = optional_int(args, "to")?;
    let total = script.units.len();
    let (start, end) = page_bounds(total, from, to);
    let units: Vec<Value> = script.units[start.saturating_sub(1)..end]
        .iter()
        .map(unit_json)
        .collect();
    let label = format!(
        "read_project_scripting(project {}) → {}/{total} unit",
        project.id,
        units.len()
    );
    let value = json!({
        "projectId": project.id,
        "preset": script.cfg.preset,
        "unit": script.cfg.unit,
        "types": script.cfg.types,
        "total": total,
        "units": units,
        "next": next_position(end, total),
    });
    Ok(output(value, label))
}

pub(super) fn diff_project_scripting(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let summary = required_str(args, "summary")?;
    let mut submission = submission(args, ctx, sources)?;
    let prefix = call_prefix("diff_project_scripting", &submission.scope);
    if !submission.issues.is_empty() {
        return Ok(rejected(&submission.issues, prefix));
    }
    fill_ids(&mut submission.blocks, PROVISIONAL_PREFIX, 0);
    let diff = scripting_diff(&submission.current, &submission.blocks);
    let stats = &diff.stats;
    let label = format!(
        "{prefix} → +{} −{} ~{}",
        stats.added, stats.removed, stats.changed
    );
    let value = json!({
        "ok": true,
        "errors": [],
        "stats": stats,
        "preview": preview(&diff),
    });
    let proposal = proposal(submission.scope, summary, diff, submission.blocks);
    let mut result = output(value, label);
    result.effects.push(ToolEffect::Proposal(proposal));
    Ok(result)
}

fn proposal(
    scope: UnitScope,
    summary: String,
    diff: ScriptingDiff,
    incoming: Vec<ScriptBlock>,
) -> ScriptingProposal {
    ScriptingProposal {
        project_id: scope.project.id,
        unit_id: scope.unit.id,
        unit: scope.script.cfg.unit,
        unit_no: scope.unit.no,
        unit_title: scope.unit.title,
        summary,
        cast: scope.cast,
        diff,
        incoming,
    }
}

fn read_unit(args: &Value, ctx: &ToolContext, sources: &Sources) -> Result<ToolOutput, String> {
    let scope = unit_scope(args, ctx, sources)?;
    let from = optional_int(args, "from")?;
    let to = optional_int(args, "to")?;
    let blocks = scope.unit.blocks.as_deref().unwrap_or_default();
    let total = blocks.len();
    let (start, end) = page_bounds(total, from, to);
    let template = block_value(&block_template())?;
    let page = blocks[start.saturating_sub(1)..end]
        .iter()
        .map(|block| compact_block(block, &template))
        .collect::<Result<Vec<Value>, String>>()?;
    let label = format!(
        "{} → {}/{total} block",
        call_prefix("read_project_scripting", &scope),
        page.len()
    );
    let cast: Vec<Value> = scope.cast.iter().map(cast_json).collect();
    let value = json!({
        "projectId": scope.project.id,
        "unitId": scope.unit.id,
        "unit": scope.script.cfg.unit,
        "no": scope.unit.no,
        "title": scope.unit.title,
        "types": scope.script.cfg.types,
        "cast": cast,
        "total": total,
        "words": spoken_words(blocks),
        "from": start,
        "to": end,
        "blocks": page,
        "next": next_position(end, total),
    });
    Ok(output(value, label))
}

fn submission(args: &Value, ctx: &ToolContext, sources: &Sources) -> Result<Submission, String> {
    let scope = unit_scope(args, ctx, sources)?;
    let blocks = required_blocks(args, "blocks")?;
    let current = scope.unit.blocks.clone().unwrap_or_default();
    let basis = ReviewBasis {
        types: &scope.script.cfg.types,
        cast: &scope.cast,
        current: &current,
    };
    let issues = validate_blocks(&basis, &blocks);
    Ok(Submission {
        scope,
        current,
        blocks,
        issues,
    })
}

fn rejected(issues: &[BlockIssue], prefix: String) -> ToolOutput {
    let label = format!("{prefix} → {} lỗi", issues.len());
    let value = json!({
        "ok": false,
        "errors": issues,
    });
    output(value, label)
}

fn call_prefix(tool: &str, scope: &UnitScope) -> String {
    format!("{tool}(project {}, {})", scope.project.id, scope.unit.id)
}

fn project_script(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<(ProjectSummary, Script), String> {
    let project_id = required_int(args, "projectId")?;
    let project = find_project(ctx, sources.projects.as_ref(), project_id)?;
    let script = stored_script(sources.details.as_ref(), project.id)?;
    Ok((project, script))
}

fn unit_scope(args: &Value, ctx: &ToolContext, sources: &Sources) -> Result<UnitScope, String> {
    let unit_id = required_str(args, "unitId")?;
    let (project, script) = project_script(args, ctx, sources)?;
    let unit = script_unit(&script, project.id, &unit_id)?;
    let cast = project_cast(&project, &script, sources)?;
    Ok(UnitScope {
        project,
        script,
        unit,
        cast,
    })
}

fn project_cast(
    project: &ProjectSummary,
    script: &Script,
    sources: &Sources,
) -> Result<Vec<CastMember>, String> {
    if let Some(cast) = &script.cast {
        return Ok(cast_of(&script.cfg.preset, &[], cast));
    }
    let knowledge = match project.novel_id {
        Some(novel_id) => Some(sources.knowledge.get(novel_id, knowledge_lang(project))?),
        None => None,
    };
    let characters = knowledge.as_ref().map(kb_characters).unwrap_or_default();
    Ok(cast_of(&script.cfg.preset, &characters, &script.extra_cast))
}

fn knowledge_lang(project: &ProjectSummary) -> &'static str {
    if project.src_kind.as_deref() != Some(TRANSLATION_KIND) {
        return SOURCE_LANG;
    }
    if project.src_lang.as_deref() == Some(ENGLISH) {
        ENGLISH
    } else {
        VIETNAMESE
    }
}

fn compact_block(block: &ScriptBlock, template: &Map<String, Value>) -> Result<Value, String> {
    let mut fields = block_value(block)?;
    fields.retain(|field, value| {
        KEPT_FIELDS.contains(&field.as_str()) || template.get(field) != Some(value)
    });
    Ok(Value::Object(fields))
}

fn unit_json(unit: &ScriptUnit) -> Value {
    let blocks = unit.blocks.as_deref().unwrap_or_default();
    json!({
        "unitId": unit.id,
        "no": unit.no,
        "title": unit.title,
        "blocks": blocks.len(),
        "words": spoken_words(blocks),
    })
}

fn cast_json(member: &CastMember) -> Value {
    json!({
        "id": member.id,
        "name": member.name,
        "kind": member.kind,
    })
}

fn block_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "id": { "type": ["string", "null"], "description": "The id of an existing block of the unit, or null for a new block." },
            "type": { "type": "string", "description": "A block type from `types`." },
            "text": { "type": "string" },
            "who": { "type": "string", "description": "A cast id; required for dialogue." },
            "paren": { "type": "string" },
            "ext": { "type": "string" },
            "ms": { "type": "integer", "minimum": 0, "description": "Pause length in milliseconds." },
            "loc": { "type": "string", "description": "Scene location; required for scene." },
            "time": { "type": "string", "description": "Scene time; defaults to MORNING." },
            "shot": { "type": "string", "description": "Shot size; defaults to WIDE." },
            "beat": { "type": "string" },
            "ref": { "type": ["string", "null"] },
            "refs": { "type": "array", "items": { "type": "string" } },
            "chars": { "type": "array", "items": { "type": "string" } }
        },
        "required": ["type"]
    })
}

pub(super) fn definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "read_project_scripting",
            "description": "List the script units of a project, or read one unit's block types, cast and blocks.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "integer" },
                    "unitId": { "type": "string", "description": "Leave out to list the units." },
                    "from": { "type": "integer", "description": "First 1-based position of the page." },
                    "to": { "type": "integer", "description": "Last 1-based position of the page." }
                },
                "required": ["projectId"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "diff_project_scripting",
            "description": "Check a full new version of one unit and preview its diff against the saved unit. Never writes; a valid diff becomes a proposal card the user accepts or rejects.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "integer" },
                    "unitId": { "type": "string" },
                    "blocks": { "type": "array", "items": block_schema(), "description": "Every block of the unit after the change, in order. Blocks left out are removed." },
                    "summary": { "type": "string", "description": "One or two sentences for the user about what the change does and why." }
                },
                "required": ["projectId", "unitId", "blocks", "summary"],
                "additionalProperties": false
            }
        }),
    ]
}
