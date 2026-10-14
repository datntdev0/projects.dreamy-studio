use super::*;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::testing::files::TempDir;
use crate::testing::lookbook::book_of;
use crate::testing::lookbook::entry_of;
use crate::testing::lookbook::variant_of;
use crate::testing::storybook::beat_at;
use crate::testing::storybook::touch_image;
use crate::testing::storybook::variant_with_files;

fn character(id: &str, name: &str, variants: Vec<LookbookVariant>) -> LookbookEntry {
    entry_of(id, name, LookbookKind::Character, variants)
}

fn beat_with(characters: &[&str], location: Option<&str>) -> Beat {
    Beat {
        characters: characters.iter().map(|key| (*key).to_string()).collect(),
        location: location.map(str::to_string),
        ..beat_at(1, "b1", "b2")
    }
}

fn chosen(entry: &str, variant: &str) -> BTreeMap<String, String> {
    BTreeMap::from([(entry.to_string(), variant.to_string())])
}

fn outfit(id: &str, name: &str, description: &str) -> LookbookVariant {
    LookbookVariant {
        name: name.to_string(),
        description: description.to_string(),
        ..variant_of(id, false, 0)
    }
}

mod storybook_rules_lookup {
    use super::*;

    #[test]
    fn keeps_twelve_characters_of_the_chapter_id() {
        assert_eq!(scene_id("chapter-0001-abcdef", 3), "bkchapter-0001b3");
        assert_eq!(scene_id("short", 12), "bkshortb12");
    }

    #[test]
    fn finds_an_entry_by_id() {
        let book = book_of(vec![character("e-1", "Hero", vec![])]);

        assert_eq!(find_entry(&book, "e-1").unwrap().name, "Hero");
    }

    #[test]
    fn finds_an_entry_by_name_ignoring_case() {
        let book = book_of(vec![character("e-1", "Hero", vec![])]);

        assert_eq!(find_entry(&book, "hERO").unwrap().id, "e-1");
        assert!(find_entry(&book, "Villain").is_none());
    }

    #[test]
    fn prefers_an_id_match_over_a_name_match() {
        let book = book_of(vec![
            character("e-1", "e-2", vec![]),
            character("e-2", "Other", vec![]),
        ]);

        assert_eq!(find_entry(&book, "e-2").unwrap().name, "Other");
    }

    #[test]
    fn resolves_the_cast_in_order_and_skips_unknown_ones() {
        let book = book_of(vec![
            character("e-1", "Hero", vec![]),
            character("e-2", "Friend", vec![]),
        ]);

        let cast = beat_characters(&book, &beat_with(&["friend", "ghost", "e-1"], None));

        let ids: Vec<&str> = cast.iter().map(|entry| entry.id.as_str()).collect();
        assert_eq!(ids, vec!["e-2", "e-1"]);
    }

    #[test]
    fn resolves_the_location_only_when_the_beat_has_one() {
        let book = book_of(vec![character("e-3", "Town", vec![])]);

        assert!(beat_location(&book, &beat_with(&[], None)).is_none());
        assert_eq!(
            beat_location(&book, &beat_with(&[], Some("town")))
                .unwrap()
                .id,
            "e-3"
        );
        assert!(beat_location(&book, &beat_with(&[], Some("sea"))).is_none());
    }
}

mod storybook_rules_variants {
    use super::*;

    fn hero() -> LookbookEntry {
        character(
            "e-1",
            "Hero",
            vec![variant_of("v-1", false, 0), variant_of("base", true, 0)],
        )
    }

    #[test]
    fn uses_the_chosen_variant() {
        let entry = hero();

        let variant = chosen_variant(&entry, &chosen("e-1", "v-1")).unwrap();

        assert_eq!(variant.id, "v-1");
    }

    #[test]
    fn falls_back_to_the_base_variant() {
        let entry = hero();

        assert_eq!(chosen_variant(&entry, &BTreeMap::new()).unwrap().id, "base");
        assert_eq!(
            chosen_variant(&entry, &chosen("e-1", "gone")).unwrap().id,
            "base"
        );
        assert_eq!(
            chosen_variant(&entry, &chosen("other", "v-1")).unwrap().id,
            "base"
        );
    }

    #[test]
    fn falls_back_to_the_first_variant_without_a_base() {
        let entry = character(
            "e-1",
            "Hero",
            vec![outfit("v-1", "A", ""), outfit("v-2", "B", "")],
        );

        assert_eq!(chosen_variant(&entry, &BTreeMap::new()).unwrap().id, "v-1");
    }

    #[test]
    fn has_no_variant_for_an_entry_without_any() {
        let entry = character("e-1", "Hero", vec![]);

        assert!(chosen_variant(&entry, &chosen("e-1", "v-1")).is_none());
    }

    #[test]
    fn lists_the_look_of_every_cast_member_and_the_place() {
        let book = book_of(vec![
            hero(),
            character("e-2", "Town", vec![variant_of("base", true, 0)]),
            character("e-3", "Bare", vec![]),
        ]);
        let beat = Beat {
            variants: chosen("e-1", "v-1"),
            ..beat_with(&["Hero", "e-3"], Some("Town"))
        };

        let variants = beat_variants(&book, &beat);

        assert_eq!(
            variants,
            BTreeMap::from([
                ("e-1".to_string(), "v-1".to_string()),
                ("e-2".to_string(), "base".to_string()),
            ])
        );
    }

    #[test]
    fn describes_a_base_look_with_the_entry_text_only() {
        let entry = hero();
        let look = BeatLook {
            entry: &entry,
            variant: entry.variants.iter().find(|variant| variant.base),
        };

        assert_eq!(look_text(&look), "Hero: Hero description");
    }

    #[test]
    fn appends_the_outfit_description() {
        let entry = character("e-1", "Hero", vec![outfit("v-1", " Cloak ", " red cape ")]);
        let look = look_of(&entry, &beat_with(&[], None));

        assert_eq!(
            look_text(&look),
            "Hero: Hero description; look \"Cloak\": red cape"
        );
    }

    #[test]
    fn leaves_out_an_outfit_without_a_description() {
        let entry = character("e-1", "Hero", vec![outfit("v-1", "Cloak", "   ")]);
        let look = look_of(&entry, &beat_with(&[], None));

        assert_eq!(look_text(&look), "Hero: Hero description");
    }
}

mod storybook_rules_images {
    use super::*;

    #[test]
    fn counts_a_beat_image_only_when_the_file_exists() {
        let dir = TempDir::new();
        let file = touch_image(dir.path(), "frame.png");
        let mut beat = beat_at(1, "b1", "b2");

        assert!(!has_image(&beat));
        beat.image = Some(dir.path().join("gone.png").to_string_lossy().into_owned());
        assert!(!has_image(&beat));
        beat.image = Some(file.to_string_lossy().into_owned());
        assert!(has_image(&beat));
    }

    #[test]
    fn prefers_the_base_variant_picture() {
        let dir = TempDir::new();
        let outfit_file = touch_image(dir.path(), "outfit.png");
        let base_file = touch_image(dir.path(), "base.png");
        let entry = character(
            "e-1",
            "Hero",
            vec![
                variant_with_files("v-1", false, &[&outfit_file], None),
                variant_with_files("base", true, &[&base_file], None),
            ],
        );

        assert_eq!(
            entry_image(&entry),
            Some(base_file.to_string_lossy().into_owned())
        );
    }

    #[test]
    fn falls_back_to_a_variant_when_the_base_has_none() {
        let dir = TempDir::new();
        let outfit_file = touch_image(dir.path(), "outfit.png");
        let entry = character(
            "e-1",
            "Hero",
            vec![
                variant_with_files("base", true, &[&dir.path().join("gone.png")], None),
                variant_with_files("v-1", false, &[&outfit_file], None),
            ],
        );

        assert_eq!(
            entry_image(&entry),
            Some(outfit_file.to_string_lossy().into_owned())
        );
    }

    #[test]
    fn uses_the_active_version_then_the_last_one() {
        let dir = TempDir::new();
        let first = touch_image(dir.path(), "one.png");
        let second = touch_image(dir.path(), "two.png");
        let files = [first.as_path(), second.as_path()];

        let active = character(
            "e-1",
            "Hero",
            vec![variant_with_files("base", true, &files, Some(1))],
        );
        let latest = character(
            "e-1",
            "Hero",
            vec![variant_with_files("base", true, &files, None)],
        );
        let unknown = character(
            "e-1",
            "Hero",
            vec![variant_with_files("base", true, &files, Some(9))],
        );

        assert_eq!(
            entry_image(&active),
            Some(first.to_string_lossy().into_owned())
        );
        assert_eq!(
            entry_image(&latest),
            Some(second.to_string_lossy().into_owned())
        );
        assert_eq!(
            entry_image(&unknown),
            Some(second.to_string_lossy().into_owned())
        );
    }

    #[test]
    fn has_no_picture_without_a_version_or_a_file() {
        let dir = TempDir::new();
        let none = character("e-1", "Hero", vec![variant_of("base", true, 0)]);
        let missing = character(
            "e-2",
            "Hero",
            vec![variant_with_files(
                "base",
                true,
                &[&dir.path().join("gone.png")],
                None,
            )],
        );

        assert!(entry_image(&none).is_none());
        assert!(entry_image(&missing).is_none());
    }

    #[test]
    fn prefers_the_variant_picture_to_the_entry_picture() {
        let dir = TempDir::new();
        let outfit_file = touch_image(dir.path(), "outfit.png");
        let base_file = touch_image(dir.path(), "base.png");
        let entry = character(
            "e-1",
            "Hero",
            vec![
                variant_with_files("base", true, &[&base_file], None),
                variant_with_files("v-1", false, &[&outfit_file], None),
            ],
        );
        let beat = Beat {
            variants: chosen("e-1", "v-1"),
            ..beat_at(1, "b1", "b2")
        };

        let picture = look_image(&look_of(&entry, &beat));

        assert_eq!(picture, Some(outfit_file.to_string_lossy().into_owned()));
    }

    #[test]
    fn falls_back_to_the_entry_picture() {
        let dir = TempDir::new();
        let base_file = touch_image(dir.path(), "base.png");
        let entry = character(
            "e-1",
            "Hero",
            vec![
                variant_with_files("base", true, &[&base_file], None),
                variant_of("v-1", false, 0),
            ],
        );
        let beat = Beat {
            variants: chosen("e-1", "v-1"),
            ..beat_at(1, "b1", "b2")
        };

        let picture = look_image(&look_of(&entry, &beat));

        assert_eq!(picture, Some(base_file.to_string_lossy().into_owned()));
    }
}
