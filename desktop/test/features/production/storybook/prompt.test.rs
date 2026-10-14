use super::*;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::testing::files::TempDir;
use crate::testing::lookbook::book_of;
use crate::testing::lookbook::entry_of;
use crate::testing::lookbook::variant_of;
use crate::testing::storybook::beat_at;
use crate::testing::storybook::entry_with_image;
use crate::testing::storybook::touch_image;
use std::path::Path;

const STYLE: &str = "Watercolor";

fn suffix() -> &'static str {
    PROMPT_SUFFIX.trim_end_matches('.')
}

fn beat_of(prompt: &str, shot: &str, characters: &[&str], location: Option<&str>) -> Beat {
    Beat {
        prompt: prompt.to_string(),
        shot: shot.to_string(),
        characters: characters.iter().map(|key| (*key).to_string()).collect(),
        location: location.map(str::to_string),
        ..beat_at(1, "b1", "b2")
    }
}

fn pictured(id: &str, name: &str, dir: &Path, file: &str) -> LookbookEntry {
    let image = touch_image(dir, file);
    entry_with_image(id, name, LookbookKind::Character, &image)
}

fn path_of(dir: &Path, file: &str) -> String {
    dir.join(file).to_string_lossy().into_owned()
}

mod storybook_prompt_text {
    use super::*;

    #[test]
    fn joins_style_prompt_shot_and_suffix() {
        let beat = beat_of("A hero walks.", "Wide", &[], None);

        let prompt = beat_prompt(&book_of(vec![]), STYLE, &beat);

        assert_eq!(
            prompt,
            format!("Watercolor. A hero walks. Shot: Wide. {}.", suffix())
        );
    }

    #[test]
    fn describes_the_cast_and_the_setting() {
        let book = book_of(vec![
            entry_of("e-1", "Hero", LookbookKind::Character, vec![]),
            entry_of("e-2", "Town", LookbookKind::Location, vec![]),
        ]);
        let beat = beat_of("Walking", "Wide", &["Hero"], Some("e-2"));

        let prompt = beat_prompt(&book, STYLE, &beat);

        assert!(prompt.contains(". Characters: Hero: Hero description. "));
        assert!(prompt.contains(". Setting: Town: Town description. "));
        assert!(prompt.find("Characters:").unwrap() < prompt.find("Setting:").unwrap());
        assert!(prompt.find("Setting:").unwrap() < prompt.find("Shot:").unwrap());
    }

    #[test]
    fn separates_several_characters_with_semicolons() {
        let book = book_of(vec![
            entry_of("e-1", "Hero", LookbookKind::Character, vec![]),
            entry_of("e-2", "Friend", LookbookKind::Character, vec![]),
        ]);
        let beat = beat_of("Walking", "Wide", &["e-1", "e-2"], None);

        let prompt = beat_prompt(&book, STYLE, &beat);

        assert!(prompt.contains("Characters: Hero: Hero description; Friend: Friend description."));
    }

    #[test]
    fn skips_empty_parts_and_trailing_dots() {
        let beat = beat_of("  ...  ", "Close up..", &[], None);

        let prompt = beat_prompt(&book_of(vec![]), "", &beat);

        assert_eq!(prompt, format!("Shot: Close up. {}.", suffix()));
        assert!(!prompt.contains(".."));
    }

    #[test]
    fn skips_a_cast_member_the_lookbook_lacks() {
        let beat = beat_of("Walking", "Wide", &["ghost"], Some("nowhere"));

        let prompt = beat_prompt(&book_of(vec![]), STYLE, &beat);

        assert!(!prompt.contains("Characters:"));
        assert!(!prompt.contains("Setting:"));
    }
}

mod storybook_prompt_references {
    use super::*;

    #[test]
    fn lists_the_cast_pictures_then_the_place_picture() {
        let dir = TempDir::new();
        let book = book_of(vec![
            pictured("e-1", "Hero", dir.path(), "hero.png"),
            pictured("e-2", "Friend", dir.path(), "friend.png"),
            entry_with_image(
                "e-3",
                "Town",
                LookbookKind::Location,
                &touch_image(dir.path(), "town.png"),
            ),
        ]);
        let beat = beat_of("", "", &["e-1", "e-2"], Some("e-3"));

        let references = beat_references(&book, &beat);

        assert_eq!(
            references,
            vec![
                path_of(dir.path(), "hero.png"),
                path_of(dir.path(), "friend.png"),
                path_of(dir.path(), "town.png"),
            ]
        );
    }

    #[test]
    fn keeps_at_most_three_references() {
        let dir = TempDir::new();
        let book = book_of(vec![
            pictured("e-1", "One", dir.path(), "1.png"),
            pictured("e-2", "Two", dir.path(), "2.png"),
            pictured("e-3", "Three", dir.path(), "3.png"),
            pictured("e-4", "Four", dir.path(), "4.png"),
        ]);
        let beat = beat_of("", "", &["e-1", "e-2", "e-3", "e-4"], None);

        let references = beat_references(&book, &beat);

        assert_eq!(
            references,
            vec![
                path_of(dir.path(), "1.png"),
                path_of(dir.path(), "2.png"),
                path_of(dir.path(), "3.png"),
            ]
        );
    }

    #[test]
    fn merges_consecutive_pictures_that_are_the_same_file() {
        let dir = TempDir::new();
        let shared = touch_image(dir.path(), "shared.png");
        let book = book_of(vec![
            entry_with_image("e-1", "One", LookbookKind::Character, &shared),
            entry_with_image("e-2", "Two", LookbookKind::Character, &shared),
            pictured("e-3", "Three", dir.path(), "3.png"),
        ]);
        let beat = beat_of("", "", &["e-1", "e-2", "e-3"], None);

        let references = beat_references(&book, &beat);

        assert_eq!(
            references,
            vec![
                path_of(dir.path(), "shared.png"),
                path_of(dir.path(), "3.png")
            ]
        );
    }

    #[test]
    fn keeps_a_picture_that_comes_back_after_another_one() {
        let dir = TempDir::new();
        let shared = touch_image(dir.path(), "shared.png");
        let book = book_of(vec![
            entry_with_image("e-1", "One", LookbookKind::Character, &shared),
            pictured("e-2", "Two", dir.path(), "2.png"),
            entry_with_image("e-3", "Three", LookbookKind::Character, &shared),
        ]);
        let beat = beat_of("", "", &["e-1", "e-2", "e-3"], None);

        let references = beat_references(&book, &beat);

        assert_eq!(references.len(), 3);
    }

    #[test]
    fn falls_back_to_the_first_picture_in_the_lookbook() {
        let dir = TempDir::new();
        let book = book_of(vec![
            entry_of(
                "e-1",
                "Bare",
                LookbookKind::Character,
                vec![variant_of("base", true, 0)],
            ),
            pictured("e-2", "Hero", dir.path(), "hero.png"),
            pictured("e-3", "Friend", dir.path(), "friend.png"),
        ]);
        let beat = beat_of("", "", &["e-1"], None);

        let references = beat_references(&book, &beat);

        assert_eq!(references, vec![path_of(dir.path(), "hero.png")]);
    }

    #[test]
    fn has_no_reference_when_nothing_has_a_picture() {
        let book = book_of(vec![entry_of(
            "e-1",
            "Bare",
            LookbookKind::Character,
            vec![],
        )]);

        assert!(beat_references(&book, &beat_of("", "", &["e-1"], None)).is_empty());
        assert!(beat_references(&book_of(vec![]), &beat_of("", "", &[], None)).is_empty());
    }
}
