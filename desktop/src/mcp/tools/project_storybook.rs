use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::production::storybook::diff::BeatIssue;
use crate::features::production::storybook::diff::StorybookProposal;
use crate::features::production::storybook::diff::beat_issues;
use crate::features::production::storybook::diff::preview;
use crate::features::production::storybook::diff::storybook_diff;
use crate::features::production::storybook::diff::trimmed_beats;
use crate::features::production::storybook::diff::with_base_locations;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatDraft;
use crate::features::production::storybook::models::StorybookBlock;
use crate::features::production::storybook::models::StorybookChapter;
use crate::features::production::storybook::service::effective_beat_seconds;
use crate::features::production::storybook::timing::blocks_timing;
use crate::features::project::models::ProjectSummary;
use crate::mcp::contract::ActionProposal;
use crate::mcp::contract::ToolEffect;
use crate::mcp::sources::Sources;
use crate::mcp::sources::project_cast;
use crate::mcp::tools::ToolContext;
use crate::mcp::tools::ToolOutput;
use crate::mcp::tools::helpers::args::optional_int;
use crate::mcp::tools::helpers::args::optional_str;
use crate::mcp::tools::helpers::args::output;
use crate::mcp::tools::helpers::args::required_int;
use crate::mcp::tools::helpers::args::required_str;
use crate::mcp::tools::helpers::paging::next_position;
use crate::mcp::tools::helpers::paging::page_bounds;
use crate::mcp::tools::helpers::scope::find_project;
use crate::shared::text::truncate;
use serde_json::Value;
use serde_json::json;
use std::collections::HashMap;

const NO_CHANGE: &str = "the proposal changes no beat";
const VARIANT_TEXT_LIMIT: usize = 160;
const MS_PER_SECOND: f64 = 1000.0;

struct UnitScope {
    project: ProjectSummary,
    chapter: StorybookChapter,
    lookbook: Vec<LookbookEntry>,
}

struct Speech {
    kind: String,
    who: String,
}

pub(super) fn read_project_storybook(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    if optional_str(args, "unitId")?.is_some() {
        return read_unit(args, ctx, sources);
    }
    let project = project_of(args, ctx, sources)?;
    let chapters = sources.details.storybook(project.id)?.chapters;
    let total = chapters.len();
    let (start, end) = page_bounds(
        total,
        optional_int(args, "from")?,
        optional_int(args, "to")?,
    );
    let units: Vec<Value> = chapters[start.saturating_sub(1)..end]
        .iter()
        .map(unit_summary)
        .collect();
    let label = format!(
        "read_project_storybook(project {}) → {}/{total} unit",
        project.id,
        units.len()
    );
    let value = json!({
        "projectId": project.id,
        "total": total,
        "units": units,
        "next": next_position(end, total),
    });
    Ok(output(value, label))
}

pub(super) fn diff_project_storybook(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ToolOutput, String> {
    let summary = required_str(args, "summary")?;
    let scope = unit_scope(args, ctx, sources)?;
    let prefix = call_prefix("diff_project_storybook", &scope);
    let beats = with_base_locations(trimmed_beats(beat_drafts(args)?), &scope.lookbook);
    let timing = blocks_timing(&scope.chapter.blocks);
    let mut issues = beat_issues(&beats, &timing, &scope.lookbook);
    if !issues.is_empty() {
        return Ok(rejected(&issues, prefix));
    }
    let current: Vec<Beat> = scope
        .chapter
        .beats
        .iter()
        .map(|item| item.beat.clone())
        .collect();
    let diff = storybook_diff(&current, &beats, &timing, &scope.lookbook);
    let stats = &diff.stats;
    if stats.added == 0 && stats.removed == 0 && stats.changed == 0 {
        issues.push(BeatIssue::general(NO_CHANGE));
        return Ok(rejected(&issues, prefix));
    }
    let label = format!(
        "{prefix} → +{} -{} ~{}",
        stats.added, stats.removed, stats.changed
    );
    let value = json!({
        "ok": true,
        "errors": [],
        "stats": diff.stats,
        "preview": preview(&diff),
    });
    let proposal = StorybookProposal {
        project_id: scope.project.id,
        unit_id: scope.chapter.id,
        unit_no: scope.chapter.no,
        unit_title: scope.chapter.title,
        summary,
        diff,
        incoming: beats,
    };
    let mut result = output(value, label);
    result
        .effects
        .push(ToolEffect::Proposal(ActionProposal::Storybook(proposal)));
    Ok(result)
}

fn beat_drafts(args: &Value) -> Result<Vec<BeatDraft>, String> {
    let value = args
        .get("beats")
        .filter(|value| !value.is_null())
        .ok_or_else(|| "missing array argument 'beats'".to_string())?;
    serde_json::from_value(value.clone()).map_err(|error| format!("argument 'beats': {error}"))
}

fn beat_json(beat: &Beat) -> Value {
    json!({
        "no": beat.no,
        "from": beat.from,
        "to": beat.to,
        "start": seconds_of(beat.start_ms),
        "end": seconds_of(beat.end_ms),
        "shot": beat.shot,
        "characters": beat.characters,
        "location": beat.location,
        "variants": beat.variants,
        "prompt": beat.prompt,
        "picture": beat.image.is_some(),
    })
}

fn block_json(block: &StorybookBlock, speech: Option<&Speech>) -> Value {
    json!({
        "id": block.id,
        "start": seconds_of(block.start_ms),
        "end": seconds_of(block.end_ms),
        "type": speech.map(|item| item.kind.as_str()),
        "who": speech.map(|item| item.who.as_str()).filter(|who| !who.is_empty()),
        "text": block.text,
    })
}

fn call_prefix(name: &str, scope: &UnitScope) -> String {
    format!("{name}(project {}, {})", scope.project.id, scope.chapter.id)
}

fn entry_json(entry: &LookbookEntry) -> Value {
    let variants: Vec<Value> = entry.variants.iter().map(variant_json).collect();
    json!({
        "id": entry.id,
        "kind": entry.kind,
        "name": entry.name,
        "variants": variants,
    })
}

fn project_of(
    args: &Value,
    ctx: &ToolContext,
    sources: &Sources,
) -> Result<ProjectSummary, String> {
    let project_id = required_int(args, "projectId")?;
    find_project(ctx, sources.projects.as_ref(), project_id)
}

fn read_unit(args: &Value, ctx: &ToolContext, sources: &Sources) -> Result<ToolOutput, String> {
    let scope = unit_scope(args, ctx, sources)?;
    let speeches = speeches_of(sources, &scope)?;
    let blocks = &scope.chapter.blocks;
    let total = blocks.len();
    let (start, end) = page_bounds(
        total,
        optional_int(args, "from")?,
        optional_int(args, "to")?,
    );
    let page: Vec<Value> = blocks[start.saturating_sub(1)..end]
        .iter()
        .map(|block| block_json(block, speeches.get(&block.id)))
        .collect();
    let beats: Vec<Value> = scope
        .chapter
        .beats
        .iter()
        .map(|item| beat_json(&item.beat))
        .collect();
    let lookbook: Vec<Value> = scope.lookbook.iter().map(entry_json).collect();
    let label = format!(
        "{} → {}/{total} block, {} beat",
        call_prefix("read_project_storybook", &scope),
        page.len(),
        beats.len()
    );
    let value = json!({
        "projectId": scope.project.id,
        "unitId": scope.chapter.id,
        "no": scope.chapter.no,
        "title": scope.chapter.title,
        "beatSeconds": effective_beat_seconds(scope.chapter.beat_seconds),
        "seconds": seconds_of(blocks_timing(blocks).total_ms),
        "total": total,
        "from": start,
        "to": end,
        "blocks": page,
        "next": next_position(end, total),
        "beats": beats,
        "lookbook": lookbook,
    });
    Ok(output(value, label))
}

fn rejected(issues: &[BeatIssue], prefix: String) -> ToolOutput {
    let label = format!("{prefix} → {} lỗi", issues.len());
    let value = json!({
        "ok": false,
        "errors": issues,
    });
    output(value, label)
}

fn seconds_of(ms: i64) -> f64 {
    (ms as f64 / MS_PER_SECOND * 10.0).round() / 10.0
}

fn speaker_name(cast: &[CastMember], who: &str) -> String {
    cast.iter()
        .find(|member| member.id == who)
        .map_or_else(|| who.to_string(), |member| member.name.clone())
}

fn speech_of(block: &ScriptBlock, cast: &[CastMember]) -> (String, Speech) {
    let speech = Speech {
        kind: block.kind.clone(),
        who: speaker_name(cast, &block.who),
    };
    (block.id.clone(), speech)
}

fn speeches_of(sources: &Sources, scope: &UnitScope) -> Result<HashMap<String, Speech>, String> {
    let Some(script) = sources.details.script(scope.project.id)? else {
        return Ok(HashMap::new());
    };
    let cast = project_cast(&script);
    Ok(script
        .units
        .iter()
        .find(|unit| unit.id == scope.chapter.id)
        .and_then(|unit| unit.blocks.as_ref())
        .into_iter()
        .flatten()
        .map(|block| speech_of(block, &cast))
        .collect())
}

fn unit_scope(args: &Value, ctx: &ToolContext, sources: &Sources) -> Result<UnitScope, String> {
    let project = project_of(args, ctx, sources)?;
    let unit_id = required_str(args, "unitId")?;
    let chapter = sources
        .details
        .storybook(project.id)?
        .chapters
        .into_iter()
        .find(|chapter| chapter.id == unit_id)
        .ok_or_else(|| format!("storybook unit {unit_id} not found"))?;
    let lookbook = sources
        .details
        .lookbook(project.id)?
        .map(|book| book.entries)
        .unwrap_or_default();
    Ok(UnitScope {
        project,
        chapter,
        lookbook,
    })
}

fn unit_summary(chapter: &StorybookChapter) -> Value {
    json!({
        "unitId": chapter.id,
        "no": chapter.no,
        "title": chapter.title,
        "blocks": chapter.blocks.len(),
        "seconds": seconds_of(blocks_timing(&chapter.blocks).total_ms),
        "beats": chapter.beats.len(),
        "pictures": chapter.beats.iter().filter(|item| item.beat.image.is_some()).count(),
    })
}

fn variant_json(variant: &LookbookVariant) -> Value {
    json!({
        "id": variant.id,
        "name": variant.name,
        "base": variant.base,
        "description": truncate(variant.description.trim(), VARIANT_TEXT_LIMIT),
    })
}

pub(super) fn definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "read_project_storybook",
            "description": "List the storybook units of a project with their voiced audio and beats, or read one unit: its voiced blocks with timings, its beat sheet and the lookbook entries and variants a beat may show.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "integer" },
                    "unitId": { "type": "string", "description": "Leave out to list the units." },
                    "from": { "type": "integer", "description": "First 1-based position of the page of units, or of blocks with `unitId`." },
                    "to": { "type": "integer", "description": "Last 1-based position of the page of units, or of blocks with `unitId`." }
                },
                "required": ["projectId"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "diff_project_storybook",
            "description": "Check a full new beat sheet for one storybook unit and preview the diff against the saved one. Never writes; a valid diff becomes a proposal card the user accepts or rejects.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "projectId": { "type": "integer" },
                    "unitId": { "type": "string" },
                    "beats": {
                        "type": "array",
                        "description": "Every beat of the unit, in order, covering every voiced block once.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "from": { "type": "string", "description": "Id of the first voiced block of the beat." },
                                "to": { "type": "string", "description": "Id of the last voiced block of the beat." },
                                "shot": { "type": "string", "enum": ["wide", "medium", "close", "extreme-close", "over-shoulder"] },
                                "characters": { "type": "array", "items": { "type": "string" }, "description": "Lookbook ids of the visible characters, at most 3." },
                                "location": { "type": ["string", "null"], "description": "Lookbook id of the place, or null." },
                                "variants": { "type": "object", "additionalProperties": { "type": "string" }, "description": "Lookbook entry id to variant id, for the characters and the location. Every character needs an outfit variant, never the base; a location left out uses its base variant." },
                                "prompt": { "type": "string", "description": "English illustration prompt for this one moment." }
                            },
                            "required": ["from", "to", "shot", "characters", "prompt"],
                            "additionalProperties": false
                        }
                    },
                    "summary": { "type": "string", "description": "One or two sentences for the user about what the change does and why." }
                },
                "required": ["projectId", "unitId", "beats", "summary"],
                "additionalProperties": false
            }
        }),
    ]
}
