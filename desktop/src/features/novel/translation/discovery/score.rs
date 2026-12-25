use crate::features::novel::translation::discovery::ngrams::Level;
use crate::features::novel::translation::discovery::units::Unit;
use std::collections::HashMap;

const BLOCK_SIZE: usize = 1000;
const CASING_FLOOR: f64 = 0.3;
const ENTROPY_CAP: f64 = 3.0;
const GLUE_LIMIT: f64 = 0.5;
const MIN_BOUNDARY: f64 = 0.35;
const MIN_COHESION: f64 = 0.1;
const MIN_OWN_SHARE: f64 = 0.3;
const MIN_UNITS: usize = 2;
const UNKNOWN_CASING: f64 = 0.5;

#[derive(Debug, Clone)]
pub struct Scored<'a> {
    pub size: usize,
    pub starts: &'a [usize],
    pub score: f64,
    edge: f64,
}

struct Glue {
    opening: Vec<f64>,
    closing: Vec<f64>,
}

struct Scorer<'a> {
    units: &'a [Unit],
    levels: &'a [Level],
    blocks: usize,
    glue: Glue,
}

struct Spread {
    coverage: f64,
    clumping: f64,
}

pub fn score_levels<'a>(units: &'a [Unit], levels: &'a [Level]) -> Vec<Scored<'a>> {
    let blocks = units.len().div_ceil(BLOCK_SIZE).max(1);
    let scorer = Scorer {
        units,
        levels,
        blocks,
        glue: glue_of(units, &levels[0], blocks),
    };
    let candidates: Vec<Scored> = levels
        .iter()
        .filter(|level| level.size >= MIN_UNITS)
        .flat_map(|level| {
            level
                .starts
                .iter()
                .filter_map(|starts| scorer.score(level.size, starts))
        })
        .collect();
    let mut kept = drop_fragments(candidates, levels);
    kept.sort_by(|left, right| {
        right
            .score
            .total_cmp(&left.score)
            .then(left.starts[0].cmp(&right.starts[0]))
    });
    kept
}

impl Scorer<'_> {
    fn boundary(&self, size: usize, starts: &[usize]) -> f64 {
        let left = freedom(starts.iter().map(|start| {
            self.units[*start]
                .joined
                .then(|| self.units[start - 1].id)
                .filter(|id| self.glue.opening[*id] <= GLUE_LIMIT)
        }));
        let right = freedom(starts.iter().map(|start| {
            self.units
                .get(start + size)
                .filter(|unit| unit.joined && self.glue.closing[unit.id] <= GLUE_LIMIT)
                .map(|unit| unit.id)
        }));
        left.min(right)
    }

    fn casing(&self, size: usize, starts: &[usize]) -> f64 {
        if self.units[starts[0]].upper.is_none() {
            return 1.0;
        }
        let inner: Vec<usize> = starts
            .iter()
            .copied()
            .filter(|start| self.units[*start].joined)
            .collect();
        if inner.is_empty() {
            return UNKNOWN_CASING;
        }
        self.upper_share(&inner, 0)
            .min(self.upper_share(&inner, size - 1))
    }

    fn cohesion(&self, size: usize, starts: &[usize]) -> f64 {
        let total = self.units.len() as f64;
        let joint = starts.len() as f64 / total;
        (1..size)
            .map(|split| {
                let left = self.levels[split - 1].count_at(starts[0]) as f64 / total;
                let right =
                    self.levels[size - split - 1].count_at(starts[0] + split) as f64 / total;
                (joint / (left * right)).ln() / -joint.ln()
            })
            .fold(1.0, f64::min)
    }

    fn score<'a>(&self, size: usize, starts: &'a [usize]) -> Option<Scored<'a>> {
        let members = &self.units[starts[0]..starts[0] + size];
        let (first, last) = (members.first()?, members.last()?);
        if members.iter().any(|unit| unit.number) || first.is_suffix() || last.is_suffix() {
            return None;
        }
        let cohesion = self.cohesion(size, starts);
        if cohesion < MIN_COHESION {
            return None;
        }
        let boundary = self.boundary(size, starts);
        if boundary < MIN_BOUNDARY {
            return None;
        }
        let clumping = spread_of(starts, self.blocks).clumping;
        let burst = clumping / (clumping + 1.0);
        let edge = 1.0 - self.glue.opening[first.id].max(self.glue.closing[last.id]);
        let casing = CASING_FLOOR + (1.0 - CASING_FLOOR) * self.casing(size, starts);
        let weight = (starts.len() as f64).log2() * (size as f64).log2();
        Some(Scored {
            size,
            starts,
            score: weight * cohesion * boundary * burst * edge * casing,
            edge,
        })
    }

    fn upper_share(&self, starts: &[usize], offset: usize) -> f64 {
        let upper = starts
            .iter()
            .filter(|start| self.units[*start + offset].upper == Some(true))
            .count();
        upper as f64 / starts.len() as f64
    }
}

fn counts_of(values: impl Iterator<Item = usize>) -> HashMap<usize, usize> {
    let mut counts = HashMap::new();
    for value in values {
        *counts.entry(value).or_default() += 1;
    }
    counts
}

fn diversity(neighbors: impl Iterator<Item = usize>, total: usize) -> f64 {
    if total < 2 {
        return 0.0;
    }
    entropy(&counts_of(neighbors), total) / (total as f64).log2()
}

fn drop_fragments<'a>(candidates: Vec<Scored<'a>>, levels: &[Level]) -> Vec<Scored<'a>> {
    let mut covers: HashMap<(usize, usize), usize> = HashMap::new();
    for candidate in candidates.iter().filter(|item| item.edge > GLUE_LIMIT) {
        for size in 1..candidate.size {
            for offset in 0..=candidate.size - size {
                if let Some(id) = levels[size - 1].id_at(candidate.starts[0] + offset) {
                    let cover = covers.entry((size, id)).or_default();
                    *cover = (*cover).max(candidate.starts.len());
                }
            }
        }
    }
    candidates
        .into_iter()
        .filter(|candidate| {
            let covered = levels[candidate.size - 1]
                .id_at(candidate.starts[0])
                .and_then(|id| covers.get(&(candidate.size, id)))
                .copied()
                .unwrap_or_default();
            1.0 - covered as f64 / candidate.starts.len() as f64 >= MIN_OWN_SHARE
        })
        .collect()
}

fn entropy(counts: &HashMap<usize, usize>, total: usize) -> f64 {
    let mut sorted: Vec<usize> = counts.values().copied().collect();
    sorted.sort_unstable();
    sorted
        .into_iter()
        .map(|count| count as f64 / total as f64)
        .map(|share| -share * share.log2())
        .sum()
}

fn freedom(neighbors: impl Iterator<Item = Option<usize>>) -> f64 {
    let neighbors: Vec<Option<usize>> = neighbors.collect();
    let total = neighbors.len();
    let limit = (total as f64).log2();
    let open = neighbors.iter().filter(|id| id.is_none()).count();
    let counts = counts_of(neighbors.into_iter().flatten());
    let value = entropy(&counts, total) + open as f64 / total as f64 * limit;
    (value / limit.min(ENTROPY_CAP)).min(1.0)
}

fn glue_of(units: &[Unit], singles: &Level, blocks: usize) -> Glue {
    let vocabulary = units.iter().map(|unit| unit.id + 1).max().unwrap_or(0);
    let mut glue = Glue {
        opening: vec![0.0; vocabulary],
        closing: vec![0.0; vocabulary],
    };
    for starts in &singles.starts {
        let id = units[starts[0]].id;
        let coverage = spread_of(starts, blocks).coverage;
        let next = starts
            .iter()
            .map(|start| units.get(start + 1).map_or(vocabulary, |unit| unit.id));
        let previous = starts.iter().map(|start| {
            start
                .checked_sub(1)
                .map_or(vocabulary, |index| units[index].id)
        });
        glue.opening[id] = coverage * diversity(next, starts.len());
        glue.closing[id] = coverage * diversity(previous, starts.len());
    }
    glue
}

fn spread_of(starts: &[usize], blocks: usize) -> Spread {
    let counts = counts_of(starts.iter().map(|start| start / BLOCK_SIZE));
    let mean = starts.len() as f64 / blocks as f64;
    let squares: usize = counts.values().map(|count| count * count).sum();
    Spread {
        coverage: counts.len() as f64 / blocks as f64,
        clumping: (squares as f64 / blocks as f64 - mean * mean) / mean,
    }
}
