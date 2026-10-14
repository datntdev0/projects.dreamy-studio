use crate::features::pipeline::jobs::lookbook::apply::DescriptionReference;
use crate::features::pipeline::jobs::lookbook::apply::MAX_WORDS;
use crate::features::pipeline::jobs::lookbook::apply::MIN_WORDS;
use crate::features::pipeline::jobs::lookbook::batch::Batch;
use crate::features::pipeline::jobs::lookbook::batch::extra_variants;
use crate::features::pipeline::jobs::lookbook::batch::target_of;
use crate::features::pipeline::jobs::review::Reviewer;
use crate::features::pipeline::jobs::review::code_check;
use crate::features::pipeline::jobs::review::review;
use crate::features::pipeline::models::PipelineCheck;
use crate::features::pipeline::models::PipelineIssue;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::preproduction::lookbook::rules::name_key;
use std::collections::HashSet;

const REVIEW_PROMPT: &str = include_str!("review.md");
const REVIEW_PURPOSE: &str = "lookbook description review";

pub struct Verification<'a> {
    pub book: &'a LookbookBook,
    pub batch: &'a Batch,
    pub reference: &'a DescriptionReference,
}

pub fn verify(target: &Verification, reviewer: &Reviewer) -> Vec<PipelineCheck> {
    let mut checks = vec![code_check(code_issues(target.book, target.reference))];
    if checks[0].pass && !target.reference.is_empty() {
        checks.push(review(reviewer, REVIEW_PURPOSE, &review_prompt(target)));
    }
    checks
}

fn review_prompt(target: &Verification) -> String {
    let (reviewed, others): (Vec<&LookbookEntry>, Vec<&LookbookEntry>) = target
        .book
        .entries
        .iter()
        .partition(|entry| target.reference.contains(&entry.id));
    let batch = target.batch;
    REVIEW_PROMPT
        .replace("{{WORLD}}", &batch.world)
        .replace("{{CHAPTERS}}", &batch.listing())
        .replace("{{KNOWLEDGE}}", &batch.knowledge_lines())
        .replace("{{CREATED}}", &batch.entry_lines(&reviewed))
        .replace("{{EXISTING}}", &batch.entry_lines(&others))
}

fn code_issues(book: &LookbookBook, reference: &DescriptionReference) -> Vec<PipelineIssue> {
    let mut issues = duplicates(book, reference);
    issues.extend(incomplete(book, reference));
    issues.extend(out_of_length(book, reference));
    issues
}

fn duplicates(book: &LookbookBook, reference: &DescriptionReference) -> Vec<PipelineIssue> {
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    let mut issues = Vec::new();
    for entry in &book.entries {
        if !ids.insert(entry.id.as_str()) {
            issues.push(PipelineIssue::new(
                "duplicate_id",
                format!("mã mục {} bị trùng", entry.id),
                target_of(&entry.id),
            ));
        }
        let fresh = names.insert(name_key(&entry.name));
        if !fresh && reference.created.contains(&entry.id) {
            issues.push(PipelineIssue::new(
                "duplicate_name",
                format!("tên {} bị trùng với một mục khác", entry.name),
                target_of(&entry.id),
            ));
        }
    }
    issues
}

fn incomplete(book: &LookbookBook, reference: &DescriptionReference) -> Vec<PipelineIssue> {
    book.entries
        .iter()
        .filter(|entry| reference.created.contains(&entry.id))
        .flat_map(missing_parts)
        .collect()
}

fn missing_parts(entry: &LookbookEntry) -> Vec<PipelineIssue> {
    let mut issues = Vec::new();
    if entry.description.trim().is_empty() {
        issues.push(PipelineIssue::new(
            "missing_description",
            format!("mục {} chưa có mô tả", entry.name),
            target_of(&entry.id),
        ));
    }
    if entry.kind != LookbookKind::Artifact && extra_variants(entry).next().is_none() {
        issues.push(PipelineIssue::new(
            "missing_variants",
            format!("mục {} chưa có biến thể", entry.name),
            target_of(&entry.id),
        ));
    }
    issues
}

fn out_of_length(book: &LookbookBook, reference: &DescriptionReference) -> Vec<PipelineIssue> {
    book.entries
        .iter()
        .filter(|entry| reference.contains(&entry.id))
        .flat_map(length_issues)
        .collect()
}

fn length_issues(entry: &LookbookEntry) -> Vec<PipelineIssue> {
    let base = length_issue(entry, "mô tả", &entry.description);
    let variants = extra_variants(entry)
        .filter(|variant| !variant.has_version())
        .filter_map(|variant| variant_length_issue(entry, variant));
    base.into_iter().chain(variants).collect()
}

fn variant_length_issue(entry: &LookbookEntry, variant: &LookbookVariant) -> Option<PipelineIssue> {
    let part = format!("biến thể {}", variant.name);
    length_issue(entry, &part, &variant.description)
}

fn length_issue(entry: &LookbookEntry, part: &str, text: &str) -> Option<PipelineIssue> {
    let words = text.split_whitespace().count();
    if words == 0 || (MIN_WORDS..=MAX_WORDS).contains(&words) {
        return None;
    }
    Some(PipelineIssue::new(
        "description_length",
        format!(
            "{part} của mục {} dài {words} từ, cần {MIN_WORDS}-{MAX_WORDS} từ",
            entry.name
        ),
        target_of(&entry.id),
    ))
}

#[cfg(test)]
#[path = "../../../../../test/features/pipeline/jobs/lookbook/verify.test.rs"]
mod tests;
