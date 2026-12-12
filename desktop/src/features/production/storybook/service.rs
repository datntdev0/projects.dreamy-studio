use crate::features::postproduction::videoeditor::catalog::UnitInfo;
use crate::features::postproduction::videoeditor::catalog::project_units;
use crate::features::preproduction::lookbook::files::LookbookFiles;
use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::production::storybook::files::StorybookFiles;
use crate::features::production::storybook::models::Beat;
use crate::features::production::storybook::models::Storybook;
use crate::features::production::storybook::models::StorybookBeat;
use crate::features::production::storybook::models::StorybookChapter;
use crate::features::production::storybook::models::StorybookEntry;
use crate::features::production::storybook::rules::beat_characters;
use crate::features::production::storybook::rules::beat_location;
use crate::features::production::storybook::rules::entry_image;
use crate::features::production::storybook::rules::has_image;
use crate::features::project::models::ProjectSummary;
use crate::features::project::service::ProjectWorkspace;
use crate::models::error::AppResult;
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
    })
}

fn beat_of(book: &LookbookBook, mut beat: Beat) -> StorybookBeat {
    if !has_image(&beat) {
        beat.image = None;
    }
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
    }
}
