use crate::features::novel::translation::discovery::units::Unit;
use std::collections::HashMap;

#[derive(Debug)]
pub struct Level {
    pub size: usize,
    pub starts: Vec<Vec<usize>>,
    ids: Vec<Option<usize>>,
}

impl Level {
    pub fn count_at(&self, start: usize) -> usize {
        self.id_at(start).map_or(0, |id| self.starts[id].len())
    }

    pub fn id_at(&self, start: usize) -> Option<usize> {
        self.ids.get(start).copied().flatten()
    }
}

pub fn count_levels(
    units: &[Unit],
    vocabulary: usize,
    max_units: usize,
    min_count: usize,
) -> Vec<Level> {
    let mut levels = vec![prune(
        1,
        units.iter().map(|unit| Some(unit.id)).collect(),
        min_count,
    )];
    for size in 2..=max_units {
        let keys = longer_keys(units, vocabulary, &levels[size - 2]);
        levels.push(prune(size, keys, min_count));
    }
    levels
}

fn longer_keys(units: &[Unit], vocabulary: usize, shorter: &Level) -> Vec<Option<usize>> {
    (0..units.len())
        .map(|start| {
            let last = units.get(start + shorter.size)?;
            let prefix = shorter.id_at(start)?;
            shorter.id_at(start + 1)?;
            last.joined.then_some(prefix * vocabulary + last.id)
        })
        .collect()
}

fn prune(size: usize, keys: Vec<Option<usize>>, min_count: usize) -> Level {
    let mut counts: HashMap<usize, usize> = HashMap::new();
    for key in keys.iter().flatten() {
        *counts.entry(*key).or_default() += 1;
    }
    let mut known: HashMap<usize, usize> = HashMap::new();
    let mut starts: Vec<Vec<usize>> = Vec::new();
    let mut ids = vec![None; keys.len()];
    for (start, key) in keys.into_iter().enumerate() {
        let Some(key) = key.filter(|key| counts[key] >= min_count) else {
            continue;
        };
        let id = *known.entry(key).or_insert(starts.len());
        if id == starts.len() {
            starts.push(Vec::new());
        }
        starts[id].push(start);
        ids[start] = Some(id);
    }
    Level { size, starts, ids }
}
