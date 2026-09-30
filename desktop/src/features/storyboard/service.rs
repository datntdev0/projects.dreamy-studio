use crate::features::pipeline::jobs::image::ImageEngine;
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
use crate::features::storyboard::models::StoryboardHifi;
use crate::features::storyboard::models::StoryboardScene;
use crate::features::storyboard::rules::require_scene_id;
use crate::features::storyboard::rules::settled;
use crate::features::storyboard::rules::settled_hifi;
use crate::features::storyboard::rules::stored_hifi;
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
            let chapters = script
                .units
                .into_iter()
                .map(|head| board_chapter(head, &chapters, &mut board.chapters))
                .collect();
            Ok(Some(Storyboard {
                project_id,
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

    pub fn get_hifi(&self, project_id: i64) -> AppResult<StoryboardHifi> {
        self.projects.with_project(project_id, |_, dir| {
            let file = StoryboardFiles::new(dir).read_hifi()?;
            Ok(settled_hifi(project_id, file))
        })
    }

    pub fn save_hifi(&self, project_id: i64, hifi: StoryboardHifi) -> AppResult<()> {
        self.projects.with_project(project_id, |_, dir| {
            StoryboardFiles::new(dir).write_hifi(&stored_hifi(hifi))
        })
    }

    pub fn engine(&self, project_id: i64) -> AppResult<(PathBuf, ImageEngine)> {
        self.projects.with_project(project_id, |_, dir| {
            let board = StoryboardFiles::new(dir).read_board()?;
            Ok((dir.to_path_buf(), board.engine))
        })
    }

    pub fn cut(&self, request: StoryboardCutRequest) -> AppResult<Vec<StoryboardFrame>> {
        require_scene_id(&request.scene_id)?;
        let files = StoryboardFiles::new(&self.projects.project_dir(request.project_id)?);
        let sheet = files.require_sheet(&request.sheet)?;
        cut_into_frames(&files, &request.scene_id, &sheet)
    }
}

pub fn cut_into_frames(
    files: &StoryboardFiles,
    scene_id: &str,
    sheet: &Path,
) -> AppResult<Vec<StoryboardFrame>> {
    let out_dir = files.frames_dir(scene_id, Utc::now().timestamp_millis())?;
    cut_frames(sheet, &out_dir)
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
