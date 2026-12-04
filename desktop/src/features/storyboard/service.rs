use crate::features::artstyle::models::ArtStyle;
use crate::features::artstyle::service::all_styles;
use crate::features::character::files::CharacterFiles;
use crate::features::character::models::CharacterEngine;
use crate::features::preproduction::scripting::chapters::ProjectChapter;
use crate::features::preproduction::scripting::chapters::project_chapters;
use crate::features::preproduction::scripting::chapters::resolve_unit;
use crate::features::preproduction::scripting::files::ScriptFiles;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::models::UnitBody;
use crate::features::preproduction::scripting::models::UnitHead;
use crate::features::project::limits::require_unique_ids;
use crate::features::project::service::ProjectWorkspace;
use crate::features::storyboard::cut::cut_frames;
use crate::features::storyboard::files::StoryboardFiles;
use crate::features::storyboard::files::rendering_scenes;
use crate::features::storyboard::models::BoardFile;
use crate::features::storyboard::models::Storyboard;
use crate::features::storyboard::models::StoryboardChapter;
use crate::features::storyboard::models::StoryboardCutRequest;
use crate::features::storyboard::models::StoryboardFrame;
use crate::features::storyboard::models::StoryboardScene;
use crate::features::storyboard::rules::require_panels;
use crate::features::storyboard::rules::require_scene_id;
use crate::features::storyboard::rules::settled;
use crate::models::error::AppResult;
use chrono::Utc;
use std::collections::BTreeMap;
use std::collections::HashSet;
use std::path::Path;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct StoryboardWorkspace {
    projects: ProjectWorkspace,
}

impl StoryboardWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn get(&self, project_id: i64) -> AppResult<Option<Storyboard>> {
        let root = self.projects.dir().to_path_buf();
        self.projects.with_project(project_id, |project, dir| {
            let Some(script) = ScriptFiles::new(dir).read_script()? else {
                return Ok(None);
            };
            let chapters = project_chapters(&root, project)?;
            let mut board = StoryboardFiles::new(dir).read_board()?;
            let style = project_style(&root, dir)?.map(|style| style.name);
            let chapters = script
                .units
                .into_iter()
                .map(|head| board_chapter(head, &chapters, &mut board.chapters))
                .collect();
            Ok(Some(Storyboard {
                project_id,
                style: style.unwrap_or_default(),
                engine: board.engine,
                chapters,
            }))
        })
    }

    pub fn save(&self, project_id: i64, board: Storyboard) -> AppResult<()> {
        let scenes = board.chapters.iter().flat_map(|chapter| &chapter.scenes);
        require_unique_ids("scene", scenes.clone().map(|scene| &scene.id))?;
        let rendering = rendering_scenes(scenes);
        self.projects.with_project(project_id, |_, dir| {
            let units = unit_ids(dir)?;
            let stored = BoardFile {
                engine: board.engine,
                chapters: board
                    .chapters
                    .into_iter()
                    .filter(|chapter| units.contains(&chapter.id))
                    .map(stored_chapter)
                    .collect(),
                ..BoardFile::default()
            };
            let files = StoryboardFiles::new(dir);
            files.write_board(&stored)?;
            files.prune(&stored, &rendering)
        })
    }

    pub fn style(&self, project_id: i64) -> AppResult<Option<ArtStyle>> {
        let root = self.projects.dir().to_path_buf();
        self.projects
            .with_project(project_id, |_, dir| project_style(&root, dir))
    }

    pub fn engine(&self, project_id: i64) -> AppResult<(PathBuf, CharacterEngine)> {
        self.projects.with_project(project_id, |_, dir| {
            let board = StoryboardFiles::new(dir).read_board()?;
            Ok((dir.to_path_buf(), board.engine))
        })
    }

    pub fn cut(&self, request: StoryboardCutRequest) -> AppResult<Vec<StoryboardFrame>> {
        require_scene_id(&request.scene_id)?;
        require_panels(request.panels)?;
        let files = StoryboardFiles::new(&self.projects.project_dir(request.project_id)?);
        let sheet = files.require_sheet(&request.sheet)?;
        cut_into_frames(&files, &request.scene_id, &sheet, request.panels)
    }
}

pub fn cut_into_frames(
    files: &StoryboardFiles,
    scene_id: &str,
    sheet: &Path,
    panels: u32,
) -> AppResult<Vec<StoryboardFrame>> {
    let out_dir = files.frames_dir(scene_id, Utc::now().timestamp_millis())?;
    cut_frames(sheet, &out_dir, panels)
}

fn project_style(workspace_dir: &Path, project_dir: &Path) -> AppResult<Option<ArtStyle>> {
    let Some(book) = CharacterFiles::new(project_dir).read_book()? else {
        return Ok(None);
    };
    Ok(all_styles(workspace_dir)?
        .into_iter()
        .find(|style| style.id == book.style))
}

fn unit_ids(dir: &Path) -> AppResult<HashSet<String>> {
    let script = ScriptFiles::new(dir).read_script()?.unwrap_or_default();
    Ok(script.units.into_iter().map(|head| head.id).collect())
}

fn board_chapter(
    head: UnitHead,
    chapters: &[ProjectChapter],
    scenes: &mut BTreeMap<String, Vec<StoryboardScene>>,
) -> StoryboardChapter {
    let mut unit = ScriptUnit::join(head, UnitBody::default());
    resolve_unit(&mut unit, chapters);
    let scenes = scenes.remove(&unit.id).unwrap_or_default();
    StoryboardChapter {
        scenes: scenes.into_iter().map(settled).collect(),
        id: unit.id,
        no: unit.no,
        title: unit.title,
    }
}

fn stored_chapter(chapter: StoryboardChapter) -> (String, Vec<StoryboardScene>) {
    let scenes = chapter.scenes.into_iter().map(settled).collect();
    (chapter.id, scenes)
}
