use crate::features::postproduction::exporter::narration::NarrationStep;
use crate::features::postproduction::exporter::narration::narration_plan;
use crate::features::preproduction::scripting::files::ScriptFiles;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::production::audiobook::files::AudiobookFiles;
use crate::features::production::storybook::models::StorybookBlock;
use crate::models::error::AppResult;
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BlockTime {
    pub id: String,
    pub start_ms: i64,
    pub end_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChapterTiming {
    pub blocks: Vec<BlockTime>,
    pub total_ms: i64,
}

impl ChapterTiming {
    pub fn position(&self, id: &str) -> Option<usize> {
        self.blocks.iter().position(|block| block.id == id)
    }
}

pub fn blocks_timing(blocks: &[StorybookBlock]) -> ChapterTiming {
    ChapterTiming {
        blocks: blocks
            .iter()
            .map(|block| BlockTime {
                id: block.id.clone(),
                start_ms: block.start_ms,
                end_ms: block.end_ms,
            })
            .collect(),
        total_ms: blocks.last().map_or(0, |block| block.end_ms),
    }
}

pub fn chapter_timing(project_dir: &Path, unit_id: &str) -> AppResult<Option<ChapterTiming>> {
    let audiobook = AudiobookFiles::new(project_dir);
    let unit = ScriptUnit {
        blocks: ScriptFiles::new(project_dir).read_unit(unit_id)?.blocks,
        ..ScriptUnit::default()
    };
    let records = audiobook.read_unit(unit_id)?.audio;
    let Some(plan) = narration_plan(&unit, &records) else {
        return Ok(None);
    };
    let mut cursor = 0;
    let mut blocks = Vec::new();
    for step in &plan.steps {
        match step {
            NarrationStep::Silence { ms } => cursor += ms,
            NarrationStep::Segment { block_id, dur_ms } => {
                blocks.push(BlockTime {
                    id: block_id.clone(),
                    start_ms: cursor,
                    end_ms: cursor + dur_ms,
                });
                cursor += dur_ms;
            }
        }
    }
    Ok(Some(ChapterTiming {
        blocks,
        total_ms: plan.total_ms(),
    }))
}

pub fn chapter_blocks(project_dir: &Path, unit_id: &str) -> AppResult<Vec<StorybookBlock>> {
    let Some(timing) = chapter_timing(project_dir, unit_id)? else {
        return Ok(Vec::new());
    };
    let body = ScriptFiles::new(project_dir).read_unit(unit_id)?;
    let texts: HashMap<&str, &str> = body
        .blocks
        .iter()
        .flatten()
        .map(|block| (block.id.as_str(), block.text.as_str()))
        .collect();
    Ok(timing
        .blocks
        .iter()
        .map(|block| StorybookBlock {
            id: block.id.clone(),
            start_ms: block.start_ms,
            end_ms: block.end_ms,
            text: texts
                .get(block.id.as_str())
                .copied()
                .unwrap_or_default()
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" "),
        })
        .collect())
}
