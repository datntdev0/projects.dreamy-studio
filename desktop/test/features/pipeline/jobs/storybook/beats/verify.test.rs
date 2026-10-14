use super::*;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::testing::lookbook::entry_of;
use crate::testing::lookbook::variant_of;
use crate::testing::storybook::beat_at;
use crate::testing::storybook::timing_of;
use std::path::PathBuf;

const TARGET_SECONDS: u32 = 8;

fn timed(no: u32, from: &str, to: &str, start_ms: i64, end_ms: i64) -> Beat {
    Beat {
        start_ms,
        end_ms,
        prompt: format!("frame {no}"),
        ..beat_at(no, from, to)
    }
}

fn sheet_of(beats: Vec<Beat>) -> BeatSheet {
    BeatSheet {
        beats,
        ..BeatSheet::default()
    }
}

fn contiguous(count: usize) -> BeatSheet {
    let halves = (0..count / 2).map(|index| {
        let first = index * 2 + 1;
        timed(
            index as u32 + 1,
            &format!("b{first}"),
            &format!("b{}", first + 1),
            0,
            TARGET_SECONDS as i64 * 1000,
        )
    });
    sheet_of(halves.collect())
}

fn source_of(blocks: usize, lookbook: Vec<LookbookEntry>) -> BeatSource {
    BeatSource {
        dir: PathBuf::new(),
        unit: ScriptUnit::default(),
        cast: Vec::new(),
        timing: timing_of(blocks),
        lookbook,
        previous: Vec::new(),
    }
}

fn hero() -> LookbookEntry {
    entry_of(
        "hero",
        "Hero",
        LookbookKind::Character,
        vec![variant_of("base", true, 0), variant_of("v-1", false, 0)],
    )
}

fn town() -> LookbookEntry {
    entry_of(
        "town",
        "Town",
        LookbookKind::Location,
        vec![variant_of("base", true, 0)],
    )
}

fn codes(issues: &[PipelineIssue]) -> Vec<&str> {
    issues.iter().map(|issue| issue.code.as_str()).collect()
}

fn targets(issues: &[PipelineIssue]) -> Vec<Option<&str>> {
    issues.iter().map(|issue| issue.target.as_deref()).collect()
}

mod storybook_verify_coverage {
    use super::*;

    #[test]
    fn accepts_beats_that_cover_the_chapter_in_order() {
        let issues = coverage_issues(&contiguous(4), &timing_of(4));

        assert!(issues.is_empty());
    }

    #[test]
    fn flags_an_empty_beat_list() {
        let issues = coverage_issues(&sheet_of(Vec::new()), &timing_of(4));

        assert_eq!(codes(&issues), vec!["coverage"]);
        assert_eq!(targets(&issues), vec![None]);
    }

    #[test]
    fn flags_a_gap_between_two_beats() {
        let sheet = sheet_of(vec![
            timed(1, "b1", "b1", 0, 100),
            timed(2, "b3", "b4", 100, 200),
        ]);

        let issues = coverage_issues(&sheet, &timing_of(4));

        assert_eq!(codes(&issues), vec!["coverage"]);
        assert_eq!(targets(&issues), vec![Some("beat:2")]);
    }

    #[test]
    fn flags_an_overlap_between_two_beats() {
        let sheet = sheet_of(vec![
            timed(1, "b1", "b3", 0, 100),
            timed(2, "b2", "b4", 100, 200),
        ]);

        let issues = coverage_issues(&sheet, &timing_of(4));

        assert_eq!(codes(&issues), vec!["coverage"]);
        assert_eq!(targets(&issues), vec![Some("beat:2")]);
    }

    #[test]
    fn flags_a_range_that_runs_backwards() {
        let sheet = sheet_of(vec![timed(1, "b2", "b1", 0, 100)]);

        let issues = coverage_issues(&sheet, &timing_of(2));

        assert_eq!(issues[0].code, "coverage");
        assert_eq!(issues[0].target.as_deref(), Some("beat:1"));
    }

    #[test]
    fn flags_a_beat_that_names_an_unknown_block() {
        let sheet = sheet_of(vec![
            timed(1, "b1", "b2", 0, 100),
            timed(2, "b3", "gone", 100, 200),
        ]);

        let issues = coverage_issues(&sheet, &timing_of(4));

        assert_eq!(codes(&issues), vec!["coverage", "coverage"]);
        assert_eq!(targets(&issues)[0], Some("beat:2"));
    }

    #[test]
    fn flags_a_chapter_that_is_not_fully_covered() {
        let sheet = sheet_of(vec![timed(1, "b1", "b2", 0, 100)]);

        let issues = coverage_issues(&sheet, &timing_of(4));

        assert_eq!(codes(&issues), vec!["coverage"]);
        assert_eq!(targets(&issues), vec![Some("beat:1")]);
    }
}

mod storybook_verify_content {
    use super::*;

    fn clean_beat() -> Beat {
        Beat {
            characters: vec!["hero".to_string()],
            location: Some("town".to_string()),
            variants: [("hero".to_string(), "v-1".to_string())].into(),
            ..timed(1, "b1", "b2", 0, 100)
        }
    }

    #[test]
    fn accepts_known_entries_variants_and_a_prompt() {
        let issues = content_issues(&clean_beat(), &[hero(), town()]);

        assert!(issues.is_empty());
    }

    #[test]
    fn flags_an_unknown_character_or_location() {
        let mut beat = clean_beat();
        beat.characters.push("ghost".to_string());
        beat.location = Some("sea".to_string());

        let issues = content_issues(&beat, &[hero(), town()]);

        assert_eq!(codes(&issues), vec!["unknown_ref"]);
        assert!(issues[0].message.contains("ghost, sea"));
        assert_eq!(issues[0].target.as_deref(), Some("beat:1"));
    }

    #[test]
    fn flags_a_variant_that_belongs_to_another_entry() {
        let mut beat = clean_beat();
        beat.variants.insert("town".to_string(), "v-1".to_string());

        let issues = content_issues(&beat, &[hero(), town()]);

        assert_eq!(codes(&issues), vec!["unknown_variant"]);
        assert!(issues[0].message.contains("town=v-1"));
    }

    #[test]
    fn flags_a_variant_of_an_unknown_entry() {
        let mut beat = clean_beat();
        beat.variants
            .insert("ghost".to_string(), "base".to_string());

        let issues = content_issues(&beat, &[hero(), town()]);

        assert_eq!(codes(&issues), vec!["unknown_variant"]);
    }

    #[test]
    fn flags_a_blank_prompt() {
        let mut beat = clean_beat();
        beat.prompt = "   ".to_string();

        let issues = content_issues(&beat, &[hero(), town()]);

        assert_eq!(codes(&issues), vec!["empty_prompt"]);
    }

    #[test]
    fn reports_every_kind_of_problem_together() {
        let mut beat = clean_beat();
        beat.characters = vec!["ghost".to_string()];
        beat.variants.insert("town".to_string(), "v-1".to_string());
        beat.prompt.clear();

        let issues = content_issues(&beat, &[hero(), town()]);

        assert_eq!(
            codes(&issues),
            vec!["unknown_ref", "unknown_variant", "empty_prompt"]
        );
    }
}

mod storybook_verify_length {
    use super::*;

    const BLOCKS: usize = 10;

    fn lasting(no: u32, seconds: f64) -> Beat {
        let first = (no as usize - 1) * 2 + 1;
        timed(
            no,
            &format!("b{first}"),
            &format!("b{}", first + 1),
            0,
            (seconds * 1000.0) as i64,
        )
    }

    fn five_beats(durations: [f64; 5]) -> BeatSheet {
        let beats = durations
            .iter()
            .zip(1..)
            .map(|(seconds, no)| lasting(no, *seconds))
            .collect();
        sheet_of(beats)
    }

    fn issues_for(sheet: &BeatSheet) -> Vec<PipelineIssue> {
        length_issues(sheet, &timing_of(BLOCKS), TARGET_SECONDS)
    }

    #[test]
    fn accepts_beats_close_to_the_target() {
        let sheet = five_beats([8.0, 7.0, 9.0, 8.0, 8.5]);

        assert!(issues_for(&sheet).is_empty());
    }

    #[test]
    fn tolerates_one_beat_out_of_five() {
        let sheet = five_beats([8.0, 8.0, 8.0, 8.0, 30.0]);

        assert!(issues_for(&sheet).is_empty());
    }

    #[test]
    fn flags_every_odd_beat_when_over_a_fifth_are_out() {
        let sheet = five_beats([8.0, 8.0, 8.0, 3.0, 30.0]);

        let issues = issues_for(&sheet);

        assert_eq!(codes(&issues), vec!["beat_length", "beat_length"]);
        assert_eq!(targets(&issues), vec![Some("beat:4"), Some("beat:5")]);
    }

    #[test]
    fn accepts_the_exact_length_limits() {
        let sheet = five_beats([4.0, 12.0, 4.0, 12.0, 8.0]);

        assert!(issues_for(&sheet).is_empty());
    }

    #[test]
    fn flags_just_outside_half_and_one_and_a_half_times() {
        let sheet = five_beats([3.9, 12.1, 8.0, 8.0, 8.0]);

        let issues = issues_for(&sheet);

        assert_eq!(targets(&issues), vec![Some("beat:1"), Some("beat:2")]);
    }

    #[test]
    fn exempts_a_beat_of_a_single_block() {
        let long_single = [
            timed(1, "b1", "b1", 0, 60_000),
            timed(2, "b2", "b2", 0, 60_000),
            timed(3, "b3", "b3", 0, 60_000),
        ];

        let issues = length_issues(&sheet_of(long_single.into()), &timing_of(3), TARGET_SECONDS);

        assert!(issues.is_empty());
    }

    #[test]
    fn states_the_length_and_the_target_in_the_message() {
        let sheet = five_beats([20.0, 20.0, 8.0, 8.0, 8.0]);

        let issues = issues_for(&sheet);

        assert!(issues[0].message.contains("20.0s"));
        assert!(issues[0].message.contains("8s"));
    }
}

mod storybook_verify_sheet {
    use super::*;

    #[test]
    fn gathers_coverage_content_and_length_issues() {
        let mut first = timed(1, "b1", "b2", 0, 30_000);
        first.characters = vec!["ghost".to_string()];
        let sheet = sheet_of(vec![first]);
        let source = source_of(4, vec![hero()]);

        let issues = beat_issues(&sheet, &source, TARGET_SECONDS);

        assert_eq!(
            codes(&issues),
            vec!["coverage", "unknown_ref", "beat_length"]
        );
    }

    #[test]
    fn finds_nothing_in_a_clean_sheet() {
        let sheet = contiguous(4);
        let source = source_of(4, vec![hero()]);

        assert!(beat_issues(&sheet, &source, TARGET_SECONDS).is_empty());
    }
}
