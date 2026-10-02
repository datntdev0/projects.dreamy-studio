use crate::features::preproduction::scripting::models::ScriptBlock;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::production::audiobook::models::AudioRecord;
use crate::features::production::audiobook::models::MixSettings;
use crate::features::production::audiobook::rules::is_voiced;
use sha2::Digest;
use sha2::Sha256;
use std::collections::BTreeMap;
use std::fmt::Write;

const PAUSE_TYPE: &str = "pause";
const SIGNATURE_LENGTH: usize = 32;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NarrationStep {
    Silence { ms: i64 },
    Segment { block_id: String, dur_ms: i64 },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NarrationPlan {
    pub steps: Vec<NarrationStep>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileStamp {
    pub modified_nanos: u128,
    pub len: u64,
}

impl NarrationPlan {
    pub fn total_ms(&self) -> i64 {
        self.steps
            .iter()
            .map(|step| match step {
                NarrationStep::Silence { ms } => *ms,
                NarrationStep::Segment { dur_ms, .. } => *dur_ms,
            })
            .sum()
    }

    pub fn block_ids(&self) -> impl Iterator<Item = &str> {
        self.steps.iter().filter_map(|step| match step {
            NarrationStep::Segment { block_id, .. } => Some(block_id.as_str()),
            NarrationStep::Silence { .. } => None,
        })
    }
}

fn seconds_to_ms(seconds: f64) -> i64 {
    (seconds * 1000.0).round() as i64
}

fn pause_step(block: &ScriptBlock) -> Option<NarrationStep> {
    (block.kind == PAUSE_TYPE && block.ms > 0).then_some(NarrationStep::Silence { ms: block.ms })
}

pub fn narration_plan(
    unit: &ScriptUnit,
    audio: &BTreeMap<String, AudioRecord>,
    mix: &MixSettings,
) -> Option<NarrationPlan> {
    let mut steps = vec![NarrationStep::Silence {
        ms: seconds_to_ms(mix.intro),
    }];
    let mut segments = 0;
    for block in unit.blocks.iter().flatten() {
        if let Some(pause) = pause_step(block) {
            steps.push(pause);
        } else if is_voiced(block) {
            let record = audio.get(&block.id)?;
            if segments > 0 {
                steps.push(NarrationStep::Silence {
                    ms: seconds_to_ms(mix.gap),
                });
            }
            steps.push(NarrationStep::Segment {
                block_id: block.id.clone(),
                dur_ms: seconds_to_ms(record.dur),
            });
            segments += 1;
        }
    }
    steps.push(NarrationStep::Silence {
        ms: seconds_to_ms(mix.outro),
    });
    (segments > 0).then_some(NarrationPlan { steps })
}

pub fn plan_signature(plan: &NarrationPlan, vol: f64, stamps: &[FileStamp]) -> String {
    let mut text = format!("vol={vol};");
    for step in &plan.steps {
        match step {
            NarrationStep::Silence { ms } => {
                let _ = write!(text, "z{ms};");
            }
            NarrationStep::Segment { block_id, dur_ms } => {
                let _ = write!(text, "s{block_id}:{dur_ms};");
            }
        }
    }
    for stamp in stamps {
        let _ = write!(text, "f{}:{};", stamp.modified_nanos, stamp.len);
    }
    let digest = format!("{:x}", Sha256::digest(text.as_bytes()));
    digest[..SIGNATURE_LENGTH].to_string()
}
