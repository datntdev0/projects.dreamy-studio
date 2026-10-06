use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookKind;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::workflow::models::WorkflowCheck;
use crate::features::workflow::models::WorkflowIssue;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::steps::lookbook::describe;
use crate::features::workflow::steps::lookbook::description::DescriptionReference;
use crate::features::workflow::steps::lookbook::description::MAX_WORDS;
use crate::features::workflow::steps::lookbook::description::MIN_WORDS;
use crate::features::workflow::steps::lookbook::description::load_batch;
use crate::features::workflow::steps::lookbook::entry_line;
use crate::features::workflow::steps::lookbook::extra_variants;
use crate::features::workflow::steps::lookbook::knowledge_lines;
use crate::features::workflow::steps::lookbook::listing;
use crate::features::workflow::steps::lookbook::name_key;
use crate::features::workflow::steps::lookbook::read_book;
use crate::features::workflow::steps::lookbook::target_of;
use crate::features::workflow::steps::reference_of;
use crate::features::workflow::verify::plan::ReviewRequest;
use crate::features::workflow::verify::plan::StepChecks;
use crate::features::workflow::verify::score::code_check;
use std::collections::HashSet;

const REVIEW_PROMPT: &str = include_str!("../../prompts/review-lookbook.md");
const REVIEW_PURPOSE: &str = "workflow lookbook review";

pub struct DescriptionChecks;

impl StepChecks for DescriptionChecks {
    fn code(&self, ctx: &StepContext, output: &StepOutput) -> WorkflowCheck {
        let loaded = reference_of::<DescriptionReference>(output).and_then(|reference| {
            let book = read_book(ctx.host, ctx.job.project_id).map_err(describe)?;
            Ok(description_issues(&book, &reference))
        });
        code_check(loaded.unwrap_or_else(|message| {
            vec![WorkflowIssue::new(
                "unreadable",
                format!("không đọc được lookbook: {message}"),
                None,
            )]
        }))
    }

    fn review(&self, ctx: &StepContext, output: &StepOutput) -> Option<ReviewRequest> {
        let reference = reference_of::<DescriptionReference>(output).ok()?;
        if reference.created.is_empty() && reference.updated.is_empty() {
            return None;
        }
        let book = read_book(ctx.host, ctx.job.project_id).ok()?;
        let batch = load_batch(ctx).ok()?;
        let (created, existing): (Vec<&LookbookEntry>, Vec<&LookbookEntry>) = book
            .entries
            .iter()
            .partition(|entry| is_reviewed(&reference, &entry.id));
        let prompt = REVIEW_PROMPT
            .replace("{{WORLD}}", &batch.world)
            .replace("{{CHAPTERS}}", &batch.listing())
            .replace(
                "{{KNOWLEDGE}}",
                &knowledge_lines(&batch.knowledge, &batch.text()),
            )
            .replace("{{CREATED}}", &entry_lines(ctx, &created))
            .replace("{{EXISTING}}", &entry_lines(ctx, &existing));
        Some(ReviewRequest {
            purpose: REVIEW_PURPOSE,
            prompt,
        })
    }
}

fn is_reviewed(reference: &DescriptionReference, id: &str) -> bool {
    reference
        .created
        .iter()
        .chain(&reference.updated)
        .any(|known| known == id)
}

fn entry_lines(ctx: &StepContext, entries: &[&LookbookEntry]) -> String {
    listing(
        entries
            .iter()
            .map(|entry| entry_line(entry, &ctx.job.run_chapters))
            .collect(),
    )
}

fn description_issues(book: &LookbookBook, reference: &DescriptionReference) -> Vec<WorkflowIssue> {
    let mut issues = duplicates(book, reference);
    issues.extend(incomplete(book, reference));
    issues.extend(out_of_length(book, reference));
    issues
}

fn out_of_length(book: &LookbookBook, reference: &DescriptionReference) -> Vec<WorkflowIssue> {
    book.entries
        .iter()
        .filter(|entry| is_reviewed(reference, &entry.id))
        .flat_map(length_issues)
        .collect()
}

fn length_issues(entry: &LookbookEntry) -> Vec<WorkflowIssue> {
    let base = length_issue(entry, "mô tả", &entry.description);
    let variants = extra_variants(entry)
        .filter(|variant| !variant.has_version())
        .filter_map(|variant| variant_length_issue(entry, variant));
    base.into_iter().chain(variants).collect()
}

fn variant_length_issue(entry: &LookbookEntry, variant: &LookbookVariant) -> Option<WorkflowIssue> {
    let part = format!("biến thể {}", variant.name);
    length_issue(entry, &part, &variant.description)
}

fn length_issue(entry: &LookbookEntry, part: &str, text: &str) -> Option<WorkflowIssue> {
    let words = text.split_whitespace().count();
    if words == 0 || (MIN_WORDS..=MAX_WORDS).contains(&words) {
        return None;
    }
    Some(WorkflowIssue::new(
        "description_length",
        format!(
            "{part} của mục {} dài {words} từ, cần {MIN_WORDS}-{MAX_WORDS} từ",
            entry.name
        ),
        target_of(&entry.id),
    ))
}

fn duplicates(book: &LookbookBook, reference: &DescriptionReference) -> Vec<WorkflowIssue> {
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    let mut issues = Vec::new();
    for entry in &book.entries {
        if !ids.insert(entry.id.as_str()) {
            issues.push(WorkflowIssue::new(
                "duplicate_id",
                format!("mã mục {} bị trùng", entry.id),
                target_of(&entry.id),
            ));
        }
        let fresh = names.insert(name_key(&entry.name));
        if !fresh && reference.created.contains(&entry.id) {
            issues.push(WorkflowIssue::new(
                "duplicate_name",
                format!("tên {} bị trùng với một mục khác", entry.name),
                target_of(&entry.id),
            ));
        }
    }
    issues
}

fn incomplete(book: &LookbookBook, reference: &DescriptionReference) -> Vec<WorkflowIssue> {
    book.entries
        .iter()
        .filter(|entry| reference.created.contains(&entry.id))
        .flat_map(missing_parts)
        .collect()
}

fn missing_parts(entry: &LookbookEntry) -> Vec<WorkflowIssue> {
    let mut issues = Vec::new();
    if entry.description.trim().is_empty() {
        issues.push(WorkflowIssue::new(
            "missing_description",
            format!("mục {} chưa có mô tả", entry.id),
            target_of(&entry.id),
        ));
    }
    if entry.kind != LookbookKind::Artifact && extra_variants(entry).next().is_none() {
        issues.push(WorkflowIssue::new(
            "missing_variants",
            format!("mục {} chưa có biến thể", entry.id),
            target_of(&entry.id),
        ));
    }
    issues
}
