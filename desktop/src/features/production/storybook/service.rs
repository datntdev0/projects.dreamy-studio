use crate::features::postproduction::exporter::catalog::UnitInfo;
use crate::features::postproduction::exporter::catalog::project_units;
use crate::features::preproduction::lookbook::files::LookbookFiles;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::service::image_format_of;
use crate::features::preproduction::lookbook::service::read_image;
use crate::features::preproduction::lookbook::service::source_extension;
use crate::features::production::storybook::beats::build_sheet;
use crate::features::production::storybook::diff::beat_issues;
use crate::features::production::storybook::diff::issues_text;
use crate::features::production::storybook::diff::trimmed_beats;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::BeatDraft;
use crate::features::production::storybook::models::Storybook;
use crate::features::production::storybook::models::StorybookBeat;
use crate::features::production::storybook::models::StorybookChapter;
use crate::features::production::storybook::models::StorybookEntry;
use crate::features::production::storybook::models::StorybookVariant;
use crate::features::production::storybook::rules::DEFAULT_BEAT_SECONDS;
use crate::features::production::storybook::rules::beat_characters;
use crate::features::production::storybook::rules::beat_location;
use crate::features::production::storybook::rules::beat_variants;
use crate::features::production::storybook::rules::entry_image;
use crate::features::production::storybook::rules::has_image;
use crate::features::production::storybook::timing::blocks_timing;
use crate::features::production::storybook::timing::chapter_blocks;
use crate::features::production::storybook::timing::chapter_timing;
use crate::features::project::models::ProjectSummary;
use crate::features::project::service::ProjectWorkspace;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use chrono::Utc;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct StorybookWorkspace {
    projects: ProjectWorkspace,
}

impl StorybookWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn get(&self, project_id: i64) -> AppResult<Storybook> {
        let root = self.projects.dir().to_path_buf();
        self.projects.with_project(project_id, |project, dir| {
            let book = read_lookbook(dir)?;
            Ok(Storybook {
                chapters: storybook_chapters(&root, project, dir, &book)?,
                entries: book.entries.iter().map(entry_of).collect(),
            })
        })
    }

    pub fn apply_beats(
        &self,
        project_id: i64,
        chapter_id: &str,
        drafts: Vec<BeatDraft>,
    ) -> AppResult<StorybookChapter> {
        let chapter = self.chapter(project_id, chapter_id)?;
        let book = self.lookbook(project_id)?;
        let drafts = trimmed_beats(drafts);
        let issues = beat_issues(&drafts, &blocks_timing(&chapter.blocks), &book.entries);
        if !issues.is_empty() {
            return Err(AppError::invalid(issues_text(&issues)));
        }
        self.save_beats(project_id, chapter_id, drafts)
    }

    pub fn delete(&self, project_id: i64) -> AppResult<()> {
        self.projects
            .with_project(project_id, |_, dir| StorybookFiles::new(dir).delete())
    }

    pub fn chapter(&self, project_id: i64, chapter_id: &str) -> AppResult<StorybookChapter> {
        self.get(project_id)?
            .chapters
            .into_iter()
            .find(|chapter| chapter.id == chapter_id)
            .ok_or_else(|| AppError::invalid(format!("chapter {chapter_id} does not exist")))
    }

    pub fn lookbook(&self, project_id: i64) -> AppResult<LookbookBook> {
        self.projects
            .with_project(project_id, |_, dir| read_lookbook(dir))
    }

    pub fn beat(&self, project_id: i64, chapter_id: &str, beat_no: u32) -> AppResult<Beat> {
        let sheet = self.projects.with_project(project_id, |_, dir| {
            StorybookFiles::new(dir).read_sheet(chapter_id)
        })?;
        sheet
            .unwrap_or_default()
            .beats
            .into_iter()
            .find(|beat| beat.no == beat_no)
            .ok_or_else(|| AppError::invalid(format!("beat {beat_no} does not exist")))
    }

    pub fn save_beats(
        &self,
        project_id: i64,
        chapter_id: &str,
        drafts: Vec<BeatDraft>,
    ) -> AppResult<StorybookChapter> {
        self.projects.with_project(project_id, |_, dir| {
            let timing = chapter_timing(dir, chapter_id)?
                .filter(|timing| !timing.blocks.is_empty())
                .ok_or_else(|| AppError::invalid("chapter has no audio yet"))?;
            StorybookFiles::new(dir).update_sheet(chapter_id, |sheet| {
                *sheet = build_sheet(
                    chapter_id,
                    effective_beat_seconds(sheet.beat_seconds),
                    &timing,
                    drafts,
                    &sheet.beats,
                )
                .ok_or_else(|| AppError::invalid("no valid beat range"))?;
                Ok(())
            })
        })?;
        self.chapter(project_id, chapter_id)
    }

    pub fn set_image(
        &self,
        project_id: i64,
        chapter_id: &str,
        beat_no: u32,
        image: Option<String>,
    ) -> AppResult<StorybookChapter> {
        self.projects.with_project(project_id, |_, dir| {
            StorybookFiles::new(dir).set_image(chapter_id, beat_no, image)
        })?;
        self.chapter(project_id, chapter_id)
    }

    pub fn import_image(
        &self,
        project_id: i64,
        chapter_id: &str,
        beat_no: u32,
        source: &Path,
    ) -> AppResult<StorybookChapter> {
        let beat = self.beat(project_id, chapter_id, beat_no)?;
        let format = image_format_of(source)?;
        let bytes = read_image(source, format)?;
        self.projects.with_project(project_id, |_, dir| {
            let files = StorybookFiles::new(dir);
            let target = files.image_path(
                &beat.scene_id,
                Utc::now().timestamp_millis(),
                &source_extension(source, format),
            )?;
            fs::write(&target, bytes)?;
            files.set_image(
                chapter_id,
                beat_no,
                Some(target.to_string_lossy().into_owned()),
            )
        })?;
        self.chapter(project_id, chapter_id)
    }
}

pub fn effective_beat_seconds(beat_seconds: u32) -> u32 {
    if beat_seconds == 0 {
        DEFAULT_BEAT_SECONDS
    } else {
        beat_seconds
    }
}

pub fn read_lookbook(dir: &Path) -> AppResult<LookbookBook> {
    Ok(LookbookFiles::new(dir)
        .read_book()?
        .map(|file| file.book)
        .unwrap_or_default())
}

pub fn storybook_chapters(
    workspace_dir: &Path,
    project: &ProjectSummary,
    dir: &Path,
    book: &LookbookBook,
) -> AppResult<Vec<StorybookChapter>> {
    let mut units = project_units(workspace_dir, project, dir)?;
    units.sort_by_key(|unit| unit.no);
    units
        .into_iter()
        .map(|unit| chapter_of(dir, book, unit))
        .collect()
}

fn chapter_of(dir: &Path, book: &LookbookBook, unit: UnitInfo) -> AppResult<StorybookChapter> {
    let sheet = StorybookFiles::new(dir)
        .read_sheet(&unit.id)?
        .unwrap_or_default();
    let blocks = chapter_blocks(dir, &unit.id)?;
    Ok(StorybookChapter {
        id: unit.id,
        no: unit.no,
        title: unit.title,
        beat_seconds: sheet.beat_seconds,
        total_ms: sheet.total_ms,
        beats: sheet
            .beats
            .into_iter()
            .map(|beat| beat_of(book, beat))
            .collect(),
        blocks,
    })
}

fn beat_of(book: &LookbookBook, mut beat: Beat) -> StorybookBeat {
    if !has_image(&beat) {
        beat.image = None;
    }
    beat.variants = beat_variants(book, &beat);
    StorybookBeat {
        cast: beat_characters(book, &beat)
            .into_iter()
            .map(|entry| entry.id.clone())
            .collect(),
        place: beat_location(book, &beat).map(|entry| entry.id.clone()),
        beat,
    }
}

fn entry_of(entry: &LookbookEntry) -> StorybookEntry {
    StorybookEntry {
        id: entry.id.clone(),
        kind: entry.kind,
        name: entry.name.clone(),
        image: entry_image(entry),
        variants: entry
            .variants
            .iter()
            .map(|variant| StorybookVariant {
                id: variant.id.clone(),
                name: variant.name.clone(),
                base: variant.base,
            })
            .collect(),
    }
}
