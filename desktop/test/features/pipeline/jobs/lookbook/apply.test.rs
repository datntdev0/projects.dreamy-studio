use super::*;
use crate::testing::lookbook::batch_of;
use crate::testing::lookbook::book_of;
use crate::testing::lookbook::entry_of;
use crate::testing::lookbook::variant_of;
use serde_json::json;

const BASE: &str = "base";
const KNOWN_KB: &str = "kb-1";

fn batch() -> Batch {
    batch_of(&[("c1", 1), ("c12", 12)], &[KNOWN_KB])
}

fn hero_book() -> LookbookBook {
    let hero = entry_of(
        "e1",
        "Hero",
        LookbookKind::Character,
        vec![variant_of(BASE, true, 0)],
    );
    book_of(vec![hero])
}

fn reply(value: Value) -> Reply {
    serde_json::from_value(value).unwrap()
}

fn proposal(name: &str, description: &str) -> Value {
    json!({ "kind": "character", "name": name, "description": description })
}

fn drafts(names: &[&str]) -> Vec<Value> {
    names
        .iter()
        .map(|name| json!({ "name": name, "description": format!("{name} look") }))
        .collect()
}

fn variant_names(entry: &LookbookEntry) -> Vec<&str> {
    entry
        .variants
        .iter()
        .map(|variant| variant.name.as_str())
        .collect()
}

fn hero_with_outfits() -> LookbookBook {
    let mut book = hero_book();
    let mut used = variant_of("used", false, 1);
    used.name = "Used".to_string();
    let mut empty = variant_of("empty", false, 0);
    empty.name = "Empty".to_string();
    book.entries[0].variants.extend([used, empty]);
    book
}

mod lookbook_apply_updates {
    use super::*;

    #[test]
    fn ignores_an_update_for_an_unknown_entry() {
        let mut book = hero_book();
        let before = book.clone();
        let incoming = reply(json!({ "updates": [{ "id": "nope", "description": "x" }] }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book, before);
        assert!(reference.is_empty());
    }

    #[test]
    fn revises_a_description_and_marks_it_updated() {
        let mut book = hero_book();
        let incoming =
            reply(json!({ "updates": [{ "id": "e1", "description": "A tall knight" }] }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book.entries[0].description, "A tall knight");
        assert_eq!(reference.updated, vec!["e1".to_string()]);
        assert!(reference.created.is_empty());
    }

    #[test]
    fn keeps_the_description_when_the_update_is_blank() {
        let mut book = hero_book();
        let incoming = reply(json!({ "updates": [{ "id": "e1", "description": "  " }] }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book.entries[0].description, "Hero description");
        assert!(reference.is_empty());
    }

    #[test]
    fn marks_nothing_when_the_update_changes_nothing() {
        let mut book = hero_book();
        let incoming = reply(json!({
            "updates": [{ "id": "e1", "description": "Hero description" }]
        }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        assert!(reference.is_empty());
    }

    #[test]
    fn resolves_chapter_numbers_from_numbers_and_labels() {
        let mut book = hero_book();
        let incoming = reply(json!({
            "updates": [{ "id": "e1", "chapters": ["Ch.12", 1, "none", 7, null] }]
        }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book.entries[0].chapters, vec!["c12", "c1"]);
        assert_eq!(reference.updated, vec!["e1".to_string()]);
    }

    #[test]
    fn does_not_repeat_a_chapter_the_entry_already_has() {
        let mut book = hero_book();
        book.entries[0].chapters = vec!["c1".to_string()];
        let incoming = reply(json!({ "updates": [{ "id": "e1", "chapters": [1] }] }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book.entries[0].chapters, vec!["c1"]);
        assert!(reference.is_empty());
    }

    #[test]
    fn fills_a_blank_description_of_an_existing_variant() {
        let mut book = hero_with_outfits();
        let incoming = reply(json!({
            "updates": [{ "id": "e1", "variants": [{ "name": " used ", "description": " worn " }] }]
        }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book.entries[0].variants[1].description, "worn");
        assert_eq!(reference.updated, vec!["e1".to_string()]);
    }

    #[test]
    fn keeps_a_written_variant_description() {
        let mut book = hero_with_outfits();
        book.entries[0].variants[1].description = "mine".to_string();
        let incoming = reply(json!({
            "updates": [{ "id": "e1", "variants": [{ "name": "Used", "description": "theirs" }] }]
        }));

        apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book.entries[0].variants[1].description, "mine");
    }

    #[test]
    fn keeps_every_variant_when_not_replacing() {
        let mut book = hero_with_outfits();
        let incoming = reply(json!({
            "updates": [{ "id": "e1", "variants": drafts(&["Fresh"]) }]
        }));

        apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(
            variant_names(&book.entries[0]),
            vec![BASE, "Used", "Empty", "Fresh"]
        );
    }

    #[test]
    fn replacing_drops_variants_without_image_or_base() {
        let mut book = hero_with_outfits();
        let incoming = reply(json!({
            "updates": [{ "id": "e1", "variants": drafts(&["Fresh"]) }]
        }));

        let reference = apply_reply(&mut book, &batch(), incoming, true);

        let names = variant_names(&book.entries[0]);
        assert_eq!(names, vec![BASE, "Used", "Fresh"]);
        assert_eq!(book.entries[0].variants[0].name, BASE);
        assert_eq!(reference.updated, vec!["e1".to_string()]);
    }

    #[test]
    fn replacing_with_blank_drafts_keeps_every_variant() {
        let mut book = hero_with_outfits();
        let incoming = reply(json!({
            "updates": [{ "id": "e1", "variants": [{ "name": "  " }] }]
        }));

        let reference = apply_reply(&mut book, &batch(), incoming, true);

        assert_eq!(book.entries[0].variants.len(), 3);
        assert!(reference.is_empty());
    }

    #[test]
    fn never_adds_variants_to_an_artifact() {
        let mut book = hero_book();
        book.entries[0].kind = LookbookKind::Artifact;
        let incoming = reply(json!({
            "updates": [{ "id": "e1", "variants": drafts(&["Cracked"]) }]
        }));

        let reference = apply_reply(&mut book, &batch(), incoming, true);

        assert_eq!(book.entries[0].variants.len(), 1);
        assert!(reference.is_empty());
    }
}

mod lookbook_apply_proposals {
    use super::*;

    #[test]
    fn creates_an_entry_with_a_base_and_every_chapter() {
        let mut book = book_of(vec![]);
        let incoming = reply(json!({ "entries": [proposal("  Mira ", "A young scout")] }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        let entry = &book.entries[0];
        assert_eq!(entry.name, "Mira");
        assert_eq!(entry.description, "A young scout");
        assert_eq!(entry.chapters, vec!["c1", "c12"]);
        assert_eq!(entry.variants.len(), 1);
        assert!(entry.variants[0].base);
        assert_eq!(reference.created, vec![entry.id.clone()]);
    }

    #[test]
    fn limits_a_new_entry_to_the_chapters_it_names() {
        let mut book = book_of(vec![]);
        let mut named = proposal("Mira", "A young scout");
        named["chapters"] = json!(["Ch.12"]);

        apply_reply(
            &mut book,
            &batch(),
            reply(json!({ "entries": [named] })),
            false,
        );

        assert_eq!(book.entries[0].chapters, vec!["c12"]);
    }

    #[test]
    fn skips_a_proposal_with_a_blank_name_or_description() {
        let mut book = book_of(vec![]);
        let incoming = reply(json!({
            "entries": [proposal("  ", "Has text"), proposal("Mira", "   ")]
        }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        assert!(book.entries.is_empty());
        assert!(reference.is_empty());
    }

    #[test]
    fn keeps_the_knowledge_link_only_when_the_batch_has_it() {
        let mut book = book_of(vec![]);
        let mut known = proposal("Mira", "A young scout");
        known["kbId"] = json!(KNOWN_KB);
        let mut unknown = proposal("Rook", "A tired guard");
        unknown["kbId"] = json!("kb-9");

        apply_reply(
            &mut book,
            &batch(),
            reply(json!({ "entries": [known, unknown] })),
            false,
        );

        assert_eq!(book.entries[0].kb_id.as_deref(), Some(KNOWN_KB));
        assert_eq!(book.entries[1].kb_id, None);
    }

    #[test]
    fn creates_at_most_ten_new_entries() {
        let mut book = book_of(vec![]);
        let proposals: Vec<Value> = (0..12)
            .map(|index| proposal(&format!("Person {index}"), "Someone"))
            .collect();

        let reference = apply_reply(
            &mut book,
            &batch(),
            reply(json!({ "entries": proposals })),
            false,
        );

        assert_eq!(book.entries.len(), 10);
        assert_eq!(reference.created.len(), 10);
        assert_eq!(book.entries[9].name, "Person 9");
    }

    #[test]
    fn adds_at_most_four_variants_to_a_new_entry() {
        let mut book = book_of(vec![]);
        let mut crowded = proposal("Mira", "A young scout");
        crowded["variants"] = json!(drafts(&["A", "B", "C", "D", "E", "F"]));

        apply_reply(
            &mut book,
            &batch(),
            reply(json!({ "entries": [crowded] })),
            false,
        );

        assert_eq!(
            variant_names(&book.entries[0]),
            vec!["Base", "A", "B", "C", "D"]
        );
        assert_eq!(book.seq, 4);
    }

    #[test]
    fn drops_repeated_and_base_named_variants() {
        let mut book = book_of(vec![]);
        let mut repeated = proposal("Mira", "A young scout");
        repeated["variants"] = json!(drafts(&["Cloak", " cloak ", "Base", ""]));

        apply_reply(
            &mut book,
            &batch(),
            reply(json!({ "entries": [repeated] })),
            false,
        );

        assert_eq!(variant_names(&book.entries[0]), vec!["Base", "Cloak"]);
    }

    #[test]
    fn gives_a_new_artifact_no_variants_beyond_the_base() {
        let mut book = book_of(vec![]);
        let mut sword = proposal("Sword", "A broken blade");
        sword["kind"] = json!("artifact");
        sword["variants"] = json!(drafts(&["Cracked"]));

        apply_reply(
            &mut book,
            &batch(),
            reply(json!({ "entries": [sword] })),
            false,
        );

        assert_eq!(book.entries[0].kind, LookbookKind::Artifact);
        assert_eq!(book.entries[0].variants.len(), 1);
    }

    #[test]
    fn merges_a_same_name_proposal_into_the_entry() {
        let mut book = hero_book();
        let mut again = proposal(" HERO ", "A different text");
        again["chapters"] = json!([12]);
        again["variants"] = json!(drafts(&["Armor"]));

        let reference = apply_reply(
            &mut book,
            &batch(),
            reply(json!({ "entries": [again] })),
            false,
        );

        assert_eq!(book.entries.len(), 1);
        let entry = &book.entries[0];
        assert_eq!(entry.description, "Hero description");
        assert_eq!(entry.chapters, vec!["c12"]);
        assert_eq!(variant_names(entry), vec![BASE, "Armor"]);
        assert_eq!(reference.updated, vec!["e1".to_string()]);
        assert!(reference.created.is_empty());
    }

    #[test]
    fn merges_a_same_name_proposal_even_without_description() {
        let mut book = hero_book();
        let mut again = proposal("Hero", "");
        again["chapters"] = json!([1]);

        apply_reply(
            &mut book,
            &batch(),
            reply(json!({ "entries": [again] })),
            false,
        );

        assert_eq!(book.entries.len(), 1);
        assert_eq!(book.entries[0].chapters, vec!["c1"]);
    }

    #[test]
    fn does_not_touch_a_same_name_entry_with_nothing_new() {
        let mut book = hero_book();
        book.entries[0].chapters = vec!["c1".to_string(), "c12".to_string()];

        let reference = apply_reply(
            &mut book,
            &batch(),
            reply(json!({ "entries": [proposal("Hero", "Whatever")] })),
            false,
        );

        assert!(reference.is_empty());
    }

    #[test]
    fn applies_updates_before_new_entries() {
        let mut book = hero_book();
        let incoming = reply(json!({
            "entries": [proposal("Mira", "A young scout")],
            "updates": [{ "id": "e1", "description": "A tall knight" }],
        }));

        let reference = apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book.entries.len(), 2);
        assert_eq!(reference.updated, vec!["e1".to_string()]);
        assert_eq!(reference.created.len(), 1);
    }
}

mod lookbook_apply_reply {
    use super::*;

    fn mixed_reply() -> Reply {
        reply(json!({
            "entries": [
                proposal("Mira", "A young scout"),
                { "kind": "location", "name": "Forest", "description": "A dark forest" },
            ],
            "updates": [
                { "id": "e1", "description": "Changed hero" },
                { "id": "e2", "description": "Changed keep" },
            ],
        }))
    }

    fn book_with_place() -> LookbookBook {
        let mut book = hero_book();
        book.entries.push(entry_of(
            "e2",
            "Keep",
            LookbookKind::Location,
            vec![variant_of(BASE, true, 0)],
        ));
        book
    }

    #[test]
    fn keeps_only_the_wanted_kinds() {
        let mut book = book_with_place();
        let mut incoming = mixed_reply();

        incoming.keep_kinds(&book, &[LookbookKind::Location]);
        apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book.entries.len(), 3);
        assert_eq!(book.entries[2].name, "Forest");
        assert_eq!(book.entries[0].description, "Hero description");
        assert_eq!(book.entries[1].description, "Changed keep");
    }

    #[test]
    fn keeps_only_updates_of_the_targets() {
        let mut book = book_with_place();
        let incoming = mixed_reply().only_updates_of(&["e2".to_string()]);

        apply_reply(&mut book, &batch(), incoming, false);

        assert_eq!(book.entries.len(), 2);
        assert_eq!(book.entries[0].description, "Hero description");
        assert_eq!(book.entries[1].description, "Changed keep");
    }
}

mod lookbook_apply_reference {
    use super::*;

    fn reference(created: &[&str], updated: &[&str]) -> DescriptionReference {
        DescriptionReference {
            created: created.iter().map(|id| (*id).to_string()).collect(),
            updated: updated.iter().map(|id| (*id).to_string()).collect(),
        }
    }

    #[test]
    fn touching_a_created_entry_does_not_mark_it_updated() {
        let mut marks = reference(&["a"], &[]);

        marks.touch("a");
        marks.touch("b");
        marks.touch("b");

        assert_eq!(marks.created, vec!["a"]);
        assert_eq!(marks.updated, vec!["b"]);
    }

    #[test]
    fn merging_does_not_repeat_known_ids() {
        let mut marks = reference(&["a"], &["b"]);

        marks.merge(reference(&["a", "c"], &["b", "d", "a"]));

        assert_eq!(marks.created, vec!["a", "c"]);
        assert_eq!(marks.updated, vec!["b", "d"]);
    }

    #[test]
    fn retaining_drops_entries_gone_from_the_book() {
        let book = hero_book();
        let mut marks = reference(&["e1", "gone"], &["e1", "also-gone"]);

        marks.retain_in(&book);

        assert_eq!(marks.created, vec!["e1"]);
        assert_eq!(marks.updated, vec!["e1"]);
        assert!(marks.contains("e1"));
        assert!(!marks.contains("gone"));
    }
}
