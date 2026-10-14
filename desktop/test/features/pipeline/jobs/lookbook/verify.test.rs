use super::*;
use crate::testing::lookbook::book_of;
use crate::testing::lookbook::entry_of;
use crate::testing::lookbook::variant_of;

const BASE: &str = "base";

fn words(count: usize) -> String {
    vec!["word"; count].join(" ")
}

fn entry(id: &str, name: &str, kind: LookbookKind, description: &str) -> LookbookEntry {
    let mut entry = entry_of(id, name, kind, vec![variant_of(BASE, true, 0)]);
    entry.description = description.to_string();
    entry
}

fn with_outfit(mut entry: LookbookEntry, description: &str, versions: usize) -> LookbookEntry {
    let mut outfit = variant_of("v-1", false, versions);
    outfit.name = "Cloak".to_string();
    outfit.description = description.to_string();
    entry.variants.push(outfit);
    entry
}

fn character(id: &str, name: &str, description: &str) -> LookbookEntry {
    entry(id, name, LookbookKind::Character, description)
}

fn complete(id: &str, name: &str) -> LookbookEntry {
    with_outfit(character(id, name, &words(MIN_WORDS)), &words(MIN_WORDS), 0)
}

fn created(ids: &[&str]) -> DescriptionReference {
    DescriptionReference {
        created: ids.iter().map(|id| (*id).to_string()).collect(),
        updated: Vec::new(),
    }
}

fn updated(ids: &[&str]) -> DescriptionReference {
    DescriptionReference {
        created: Vec::new(),
        updated: ids.iter().map(|id| (*id).to_string()).collect(),
    }
}

fn codes(book: &LookbookBook, reference: &DescriptionReference) -> Vec<String> {
    code_issues(book, reference)
        .into_iter()
        .map(|issue| issue.code)
        .collect()
}

mod lookbook_verify_duplicates {
    use super::*;

    #[test]
    fn flags_a_repeated_entry_id() {
        let ok = words(MIN_WORDS);
        let book = book_of(vec![
            character("e1", "Mira", &ok),
            character("e1", "Rook", &ok),
        ]);

        let issues = code_issues(&book, &updated(&[]));

        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].code, "duplicate_id");
        assert_eq!(issues[0].target.as_deref(), Some("ref:e1"));
    }

    #[test]
    fn flags_a_created_entry_named_like_another() {
        let book = book_of(vec![complete("e1", "Mira"), complete("e2", " MIRA ")]);

        let issues = code_issues(&book, &created(&["e2"]));

        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].code, "duplicate_name");
        assert_eq!(issues[0].target.as_deref(), Some("ref:e2"));
    }

    #[test]
    fn ignores_a_repeated_name_on_an_older_entry() {
        let book = book_of(vec![complete("e1", "Mira"), complete("e2", "Mira")]);

        let found = codes(&book, &created(&["e1"]));

        assert!(found.is_empty());
    }
}

mod lookbook_verify_completeness {
    use super::*;

    #[test]
    fn flags_a_created_entry_without_a_description() {
        let book = book_of(vec![with_outfit(
            character("e1", "Mira", "  "),
            &words(60),
            0,
        )]);

        let found = codes(&book, &created(&["e1"]));

        assert_eq!(found, vec!["missing_description"]);
    }

    #[test]
    fn flags_a_created_character_without_extra_variants() {
        let book = book_of(vec![character("e1", "Mira", &words(60))]);

        let found = codes(&book, &created(&["e1"]));

        assert_eq!(found, vec!["missing_variants"]);
    }

    #[test]
    fn exempts_a_created_artifact_from_variants() {
        let sword = entry("e1", "Sword", LookbookKind::Artifact, &words(60));

        let found = codes(&book_of(vec![sword]), &created(&["e1"]));

        assert!(found.is_empty());
    }

    #[test]
    fn does_not_demand_variants_of_an_updated_entry() {
        let book = book_of(vec![character("e1", "Mira", "")]);

        let found = codes(&book, &updated(&["e1"]));

        assert!(found.is_empty());
    }

    #[test]
    fn reports_both_gaps_of_an_empty_created_entry() {
        let book = book_of(vec![character("e1", "Mira", "")]);

        let found = codes(&book, &created(&["e1"]));

        assert_eq!(found, vec!["missing_description", "missing_variants"]);
    }

    #[test]
    fn passes_a_complete_created_entry() {
        let complete = with_outfit(character("e1", "Mira", &words(60)), &words(60), 0);

        let found = codes(&book_of(vec![complete]), &created(&["e1"]));

        assert!(found.is_empty());
    }
}

mod lookbook_verify_length {
    use super::*;

    fn lengths_of(description: &str) -> Vec<String> {
        let book = book_of(vec![character("e1", "Mira", description)]);
        codes(&book, &updated(&["e1"]))
    }

    #[test]
    fn accepts_the_exact_word_limits() {
        assert!(lengths_of(&words(MIN_WORDS)).is_empty());
        assert!(lengths_of(&words(MAX_WORDS)).is_empty());
    }

    #[test]
    fn flags_a_description_outside_the_limits() {
        assert_eq!(
            lengths_of(&words(MIN_WORDS - 1)),
            vec!["description_length"]
        );
        assert_eq!(
            lengths_of(&words(MAX_WORDS + 1)),
            vec!["description_length"]
        );
    }

    #[test]
    fn counts_words_not_whitespace() {
        let spaced = vec!["word"; MIN_WORDS].join("  \n ");

        assert!(lengths_of(&format!("  {spaced}  ")).is_empty());
    }

    #[test]
    fn skips_an_empty_description() {
        assert!(lengths_of("").is_empty());
    }

    #[test]
    fn reports_the_word_count_and_the_range() {
        let book = book_of(vec![character("e1", "Mira", &words(3))]);

        let issues = code_issues(&book, &updated(&["e1"]));

        assert_eq!(issues[0].target.as_deref(), Some("ref:e1"));
        assert!(issues[0].message.contains("3"));
        assert!(
            issues[0]
                .message
                .contains(&format!("{MIN_WORDS}-{MAX_WORDS}"))
        );
    }

    #[test]
    fn checks_a_variant_that_has_no_image_yet() {
        let book = book_of(vec![with_outfit(
            character("e1", "Mira", &words(60)),
            &words(5),
            0,
        )]);

        let issues = code_issues(&book, &updated(&["e1"]));

        assert_eq!(issues.len(), 1);
        assert_eq!(issues[0].code, "description_length");
        assert!(issues[0].message.contains("Cloak"));
    }

    #[test]
    fn skips_a_variant_that_already_has_an_image() {
        let book = book_of(vec![with_outfit(
            character("e1", "Mira", &words(60)),
            &words(5),
            1,
        )]);

        let found = codes(&book, &updated(&["e1"]));

        assert!(found.is_empty());
    }

    #[test]
    fn skips_entries_the_job_did_not_touch() {
        let book = book_of(vec![character("e1", "Mira", &words(3))]);

        let found = codes(&book, &updated(&["other"]));

        assert!(found.is_empty());
    }
}
