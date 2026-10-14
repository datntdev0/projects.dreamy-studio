use super::*;
use crate::testing::storybook::beat_at;
use crate::testing::storybook::beat_draft;
use crate::testing::storybook::block_start;
use crate::testing::storybook::chapter_total;
use crate::testing::storybook::timing_of;

const CHAPTER: &str = "chapter-0001-abcdef";
const BLOCK_COUNT: usize = 4;
const BEAT_SECONDS: u32 = 8;

fn build(drafts: Vec<BeatDraft>, previous: &[Beat]) -> Option<BeatSheet> {
    build_sheet(
        CHAPTER,
        BEAT_SECONDS,
        &timing_of(BLOCK_COUNT),
        drafts,
        previous,
    )
}

fn ranges(sheet: &BeatSheet) -> Vec<(&str, &str)> {
    sheet
        .beats
        .iter()
        .map(|beat| (beat.from.as_str(), beat.to.as_str()))
        .collect()
}

fn built(drafts: Vec<BeatDraft>) -> BeatSheet {
    build(drafts, &[]).unwrap()
}

fn imaged(no: u32, from: &str, to: &str, image: &str) -> Beat {
    Beat {
        image: Some(image.to_string()),
        ..beat_at(no, from, to)
    }
}

mod storybook_sheet_layout {
    use super::*;

    #[test]
    fn numbers_the_beats_and_names_their_scenes() {
        let sheet = built(vec![beat_draft("b1", "b2"), beat_draft("b3", "b4")]);

        assert_eq!(sheet.chapter_id, CHAPTER);
        assert_eq!(sheet.beat_seconds, BEAT_SECONDS);
        assert_eq!(sheet.beats[0].no, 1);
        assert_eq!(sheet.beats[1].no, 2);
        assert_eq!(sheet.beats[0].scene_id, "bkchapter-0001b1");
        assert_eq!(sheet.beats[1].scene_id, "bkchapter-0001b2");
    }

    #[test]
    fn starts_the_first_beat_at_zero_and_chains_the_rest() {
        let sheet = built(vec![beat_draft("b1", "b2"), beat_draft("b3", "b4")]);

        assert_eq!(sheet.beats[0].start_ms, 0);
        assert_eq!(sheet.beats[0].end_ms, block_start(2));
        assert_eq!(sheet.beats[1].start_ms, block_start(2));
    }

    #[test]
    fn ends_the_last_beat_with_the_chapter() {
        let sheet = built(vec![beat_draft("b1", "b2"), beat_draft("b3", "b4")]);

        assert_eq!(sheet.total_ms, chapter_total(BLOCK_COUNT));
        assert_eq!(sheet.beats[1].end_ms, chapter_total(BLOCK_COUNT));
    }

    #[test]
    fn covers_a_chapter_of_one_block_with_one_beat() {
        let sheet = build_sheet(
            CHAPTER,
            BEAT_SECONDS,
            &timing_of(1),
            vec![beat_draft("b1", "b1")],
            &[],
        )
        .unwrap();

        assert_eq!(ranges(&sheet), vec![("b1", "b1")]);
        assert_eq!(sheet.beats[0].start_ms, 0);
        assert_eq!(sheet.beats[0].end_ms, chapter_total(1));
    }

    #[test]
    fn copies_the_text_fields_of_the_draft() {
        let mut draft = beat_draft("b1", "b4");
        draft.characters = vec!["hero".to_string()];

        let sheet = built(vec![draft]);

        assert_eq!(sheet.beats[0].shot, "wide");
        assert_eq!(sheet.beats[0].prompt, "frame b1-b4");
        assert_eq!(sheet.beats[0].characters, vec!["hero".to_string()]);
    }
}

mod storybook_sheet_repair {
    use super::*;

    #[test]
    fn normalises_a_swapped_range() {
        let sheet = built(vec![beat_draft("b2", "b1"), beat_draft("b4", "b3")]);

        assert_eq!(ranges(&sheet), vec![("b1", "b2"), ("b3", "b4")]);
    }

    #[test]
    fn sorts_the_beats_by_their_first_block() {
        let sheet = built(vec![beat_draft("b3", "b4"), beat_draft("b1", "b2")]);

        assert_eq!(ranges(&sheet), vec![("b1", "b2"), ("b3", "b4")]);
        assert_eq!(sheet.beats[0].no, 1);
    }

    #[test]
    fn skips_a_beat_inside_the_previous_one() {
        let sheet = built(vec![
            beat_draft("b1", "b3"),
            beat_draft("b2", "b3"),
            beat_draft("b4", "b4"),
        ]);

        assert_eq!(ranges(&sheet), vec![("b1", "b3"), ("b4", "b4")]);
    }

    #[test]
    fn trims_the_start_of_an_overlapping_beat() {
        let sheet = built(vec![beat_draft("b1", "b3"), beat_draft("b2", "b4")]);

        assert_eq!(ranges(&sheet), vec![("b1", "b3"), ("b4", "b4")]);
    }

    #[test]
    fn closes_a_gap_by_extending_the_previous_beat() {
        let sheet = built(vec![beat_draft("b1", "b1"), beat_draft("b3", "b4")]);

        assert_eq!(ranges(&sheet), vec![("b1", "b2"), ("b3", "b4")]);
    }

    #[test]
    fn starts_the_first_beat_at_the_first_block() {
        let sheet = built(vec![beat_draft("b2", "b3"), beat_draft("b4", "b4")]);

        assert_eq!(ranges(&sheet), vec![("b1", "b3"), ("b4", "b4")]);
        assert_eq!(sheet.beats[0].start_ms, 0);
    }

    #[test]
    fn extends_the_last_beat_to_the_final_block() {
        let sheet = built(vec![beat_draft("b1", "b1"), beat_draft("b2", "b2")]);

        assert_eq!(ranges(&sheet), vec![("b1", "b1"), ("b2", "b4")]);
    }

    #[test]
    fn drops_drafts_that_name_an_unknown_block() {
        let sheet = built(vec![
            beat_draft("b1", "b2"),
            beat_draft("b3", "missing"),
            beat_draft("missing", "b4"),
        ]);

        assert_eq!(ranges(&sheet), vec![("b1", "b4")]);
    }

    #[test]
    fn returns_nothing_without_a_valid_draft() {
        assert!(build(Vec::new(), &[]).is_none());
        assert!(build(vec![beat_draft("x", "y")], &[]).is_none());
        assert!(build(vec![beat_draft("b1", "y")], &[]).is_none());
    }
}

mod storybook_sheet_content {
    use super::*;

    fn located(location: Option<&str>) -> Option<String> {
        let mut draft = beat_draft("b1", "b4");
        draft.location = location.map(str::to_string);
        built(vec![draft]).beats[0].location.clone()
    }

    fn with_variants(entries: &[(&str, &str)], cast: &[&str], place: Option<&str>) -> Beat {
        let mut draft = beat_draft("b1", "b4");
        draft.characters = cast.iter().map(|id| (*id).to_string()).collect();
        draft.location = place.map(str::to_string);
        draft.variants = entries
            .iter()
            .map(|(entry, variant)| ((*entry).to_string(), (*variant).to_string()))
            .collect();
        built(vec![draft]).beats.remove(0)
    }

    #[test]
    fn keeps_a_location_that_names_an_entry() {
        assert_eq!(located(Some("lb-town")), Some("lb-town".to_string()));
    }

    #[test]
    fn drops_an_empty_blank_or_null_location() {
        for location in [None, Some(""), Some("   "), Some("null")] {
            assert_eq!(located(location), None, "location {location:?}");
        }
    }

    #[test]
    fn keeps_variants_of_cast_and_place_only() {
        let beat = with_variants(
            &[("hero", "v-1"), ("town", "v-2"), ("villain", "v-3")],
            &["hero"],
            Some("town"),
        );

        let kept: Vec<(&str, &str)> = beat
            .variants
            .iter()
            .map(|(entry, variant)| (entry.as_str(), variant.as_str()))
            .collect();
        assert_eq!(kept, vec![("hero", "v-1"), ("town", "v-2")]);
    }

    #[test]
    fn drops_a_blank_variant_id() {
        let beat = with_variants(&[("hero", ""), ("town", "  ")], &["hero"], Some("town"));

        assert!(beat.variants.is_empty());
    }

    #[test]
    fn keeps_the_image_of_an_identical_range() {
        let previous = [
            imaged(1, "b1", "b2", "one.png"),
            imaged(2, "b3", "b4", "two.png"),
        ];

        let sheet = build(
            vec![beat_draft("b1", "b2"), beat_draft("b3", "b4")],
            &previous,
        )
        .unwrap();

        assert_eq!(sheet.beats[0].image.as_deref(), Some("one.png"));
        assert_eq!(sheet.beats[1].image.as_deref(), Some("two.png"));
    }

    #[test]
    fn follows_the_range_when_the_beat_number_moves() {
        let previous = [imaged(2, "b3", "b4", "two.png")];

        let sheet = build(
            vec![beat_draft("b1", "b2"), beat_draft("b3", "b4")],
            &previous,
        )
        .unwrap();

        assert_eq!(sheet.beats[0].image, None);
        assert_eq!(sheet.beats[1].image.as_deref(), Some("two.png"));
    }

    #[test]
    fn drops_the_image_when_either_end_moves() {
        let previous = [imaged(1, "b1", "b2", "one.png")];

        let shorter = build(vec![beat_draft("b1", "b1")], &previous).unwrap();
        let later = build(vec![beat_draft("b2", "b4")], &previous).unwrap();

        assert_eq!(shorter.beats[0].image, None);
        assert_eq!(later.beats[0].image, None);
    }
}
