use crate::features::library::images;
use crate::features::library::images::ImageFiles;
use crate::features::library::models::LibraryImage;
use crate::features::library::models::LibrarySound;
use crate::features::library::models::LibraryVideo;
use crate::features::library::sounds;
use crate::features::library::sounds::SoundFiles;
use crate::features::library::videos;
use crate::features::library::videos::VideoFiles;
use crate::features::postproduction::videoeditor::files::EncoderFiles;
use crate::features::postproduction::videoeditor::files::NarrationPaths;
use crate::features::postproduction::videoeditor::mixdown::segment_stamps;
use crate::features::postproduction::videoeditor::models::EncoderMedia;
use crate::features::postproduction::videoeditor::models::EncoderMediaKind;
use crate::features::postproduction::videoeditor::models::EncoderMediaSource;
use crate::features::postproduction::videoeditor::models::NarrationMeta;
use crate::features::postproduction::videoeditor::narration::NarrationPlan;
use crate::features::postproduction::videoeditor::narration::narration_plan;
use crate::features::postproduction::videoeditor::narration::plan_signature;
use crate::features::postproduction::videoeditor::urls::SOUND_SCHEME;
use crate::features::postproduction::videoeditor::urls::VIDEO_SCHEME;
use crate::features::postproduction::videoeditor::urls::encoder_url;
use crate::features::postproduction::videoeditor::urls::scheme_url;
use crate::features::preproduction::scripting::chapters::ProjectChapter;
use crate::features::preproduction::scripting::chapters::project_chapters;
use crate::features::preproduction::scripting::chapters::resolve_unit;
use crate::features::preproduction::scripting::files::ScriptFiles;
use crate::features::preproduction::scripting::files::is_safe_id;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::preproduction::scripting::models::UnitBody;
use crate::features::preproduction::scripting::models::UnitHead;
use crate::features::production::audiobook::files::AudiobookFiles;
use crate::features::production::audiobook::models::AudioRecord;
use crate::features::production::audiobook::voice::voice_error;
use crate::features::production::canvas::files::CanvasFiles;
use crate::features::project::models::ProjectSummary;
use crate::features::storyboard::files::StoryboardFiles;
use crate::features::storyboard::models::HifiFrameState;
use crate::features::storyboard::models::StoryboardScene;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::infra::storage::database::Database;
use crate::models::error::AppResult;
use crate::models::media::image::ImageFormat;
use crate::models::media::sound::SoundFormat;
use crate::models::media::video::VideoFormat;
use image::ImageReader;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

pub const STORYBOARD_PREFIX: &str = "sb:";
pub const CANVAS_PREFIX: &str = "cv:";
pub const NARRATION_PREFIX: &str = "ab:";
pub const LIBRARY_IMAGE_PREFIX: &str = "lib:image:";
pub const LIBRARY_SOUND_PREFIX: &str = "lib:sound:";
pub const LIBRARY_VIDEO_PREFIX: &str = "lib:video:";
pub const IMPORT_PREFIX: &str = "imp:";
pub const TITLE_PREFIX: &str = "title:";
pub const EFFECT_PREFIX: &str = "effect:";
pub const SPECTRUM_MEDIA: &str = "effect:spectrum";

const TITLE_GROUP: &str = "Titles";
const EFFECT_GROUP: &str = "Effects";
const SPECTRUM_NAME: &str = "Audio Spectrum";
const IMAGE_GROUP: &str = "Library images";
const IMPORT_GROUP: &str = "Imported images";
const SOUND_GROUP: &str = "Library sounds";
const VIDEO_GROUP: &str = "Library videos";
const CANVAS_GROUP: &str = "Canvas";
const AUDIOBOOK_GROUP: &str = "Audiobook";
const CHAPTER_WORDS: [&str; 2] = ["chương", "chapter"];
const TITLES: [(&str, &str); 3] = [
    ("title:main", "Main title"),
    ("title:lower", "Lower third"),
    ("title:credits", "Credits"),
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitInfo {
    pub id: String,
    pub chapter_id: Option<String>,
    pub no: i64,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoryFrame {
    pub media_id: String,
    pub unit_id: String,
    pub unit_no: i64,
    pub scene_no: usize,
    pub scene_title: String,
    pub index: u32,
    pub path: PathBuf,
}

#[derive(Debug, Clone)]
pub struct NarrationSource {
    pub project_id: i64,
    pub unit_id: String,
    pub audiobook: AudiobookFiles,
    pub plan: NarrationPlan,
    pub records: BTreeMap<String, AudioRecord>,
    pub vol: f64,
    pub signature: String,
    pub paths: NarrationPaths,
}

#[derive(Debug, Clone)]
pub struct CatalogItem {
    pub media: EncoderMedia,
    pub file: Option<PathBuf>,
    pub subtitles: Option<PathBuf>,
    pub narration: Option<NarrationSource>,
}

impl CatalogItem {
    fn plain(media: EncoderMedia, file: Option<PathBuf>) -> Self {
        Self {
            media,
            file,
            subtitles: None,
            narration: None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct CatalogInput {
    pub workspace_dir: PathBuf,
    pub current: ProjectSummary,
    pub projects: Vec<ProjectSummary>,
}

impl CatalogInput {
    pub fn project_dir(&self, project: &ProjectSummary) -> PathBuf {
        self.workspace_dir.join(&project.folder)
    }

    pub fn current_dir(&self) -> PathBuf {
        self.project_dir(&self.current)
    }

    fn narration_sources(&self) -> Vec<&ProjectSummary> {
        let novel_id = self.current.novel_id;
        let siblings = self.projects.iter().filter(|project| {
            project.id != self.current.id && !project.archived && project.novel_id == novel_id
        });
        let mut sources = vec![&self.current];
        if novel_id.is_some() {
            sources.extend(siblings);
        }
        sources
    }
}

fn display_title(title: &str, no: i64) -> String {
    let title = title.trim();
    if title.is_empty() {
        format!("Chapter {no}")
    } else {
        title.to_string()
    }
}

fn unit_info(head: UnitHead, chapters: &[ProjectChapter]) -> UnitInfo {
    let mut unit = ScriptUnit::join(head, UnitBody::default());
    resolve_unit(&mut unit, chapters);
    UnitInfo {
        title: display_title(&unit.title, unit.no),
        id: unit.id,
        chapter_id: unit.chapter_id,
        no: unit.no,
    }
}

pub fn project_units(
    workspace_dir: &Path,
    project: &ProjectSummary,
    dir: &Path,
) -> AppResult<Vec<UnitInfo>> {
    let Some(script) = ScriptFiles::new(dir).read_script()? else {
        return Ok(Vec::new());
    };
    let chapters = project_chapters(workspace_dir, project)?;
    Ok(script
        .units
        .into_iter()
        .map(|head| unit_info(head, &chapters))
        .collect())
}

fn active_path(state: &HifiFrameState) -> Option<PathBuf> {
    let active = state.active?;
    let render = state.renders.iter().find(|render| render.no == active)?;
    let path = PathBuf::from(&render.path);
    path.is_file().then_some(path)
}

fn scene_frames(
    hifi: &BTreeMap<String, HifiFrameState>,
    unit: &UnitInfo,
    scene_no: usize,
    scene: &StoryboardScene,
) -> Vec<StoryFrame> {
    let mut indices: Vec<u32> = scene.frames.iter().map(|frame| frame.index).collect();
    indices.sort_unstable();
    indices.dedup();
    indices
        .into_iter()
        .filter_map(|index| {
            let key = format!("{}#{index}", scene.id);
            let path = hifi.get(&key).and_then(active_path)?;
            Some(StoryFrame {
                media_id: format!("{STORYBOARD_PREFIX}{key}"),
                unit_id: unit.id.clone(),
                unit_no: unit.no,
                scene_no,
                scene_title: scene.title.clone(),
                index,
                path,
            })
        })
        .collect()
}

pub fn story_frames(dir: &Path, units: &[UnitInfo]) -> AppResult<Vec<StoryFrame>> {
    let files = StoryboardFiles::new(dir);
    let board = files.read_board()?;
    let hifi = files.read_hifi()?;
    let mut frames = Vec::new();
    for unit in units {
        let scenes = board.chapters.get(&unit.id).map_or(&[][..], Vec::as_slice);
        for (position, scene) in scenes.iter().enumerate() {
            frames.extend(scene_frames(&hifi.frames, unit, position + 1, scene));
        }
    }
    Ok(frames)
}

fn story_item(frame: StoryFrame) -> CatalogItem {
    let reference = frame.media_id[STORYBOARD_PREFIX.len()..].to_string();
    let mut media = EncoderMedia::new(
        frame.media_id,
        EncoderMediaKind::Image,
        EncoderMediaSource::Storyboard,
        reference,
        format!("Sc{} · Frame {}", frame.scene_no, frame.index + 1),
    );
    media.group = format!("Ch{} · {}", frame.unit_no, frame.scene_title);
    media.unit_id = Some(frame.unit_id);
    let url = encoder_url(&frame.path);
    media.thumb = Some(url.clone());
    media.url = Some(url);
    set_size(&mut media, image_size(&frame.path));
    CatalogItem::plain(media, Some(frame.path))
}

fn canvas_items(dir: &Path) -> AppResult<Vec<CatalogItem>> {
    let files = CanvasFiles::new(dir);
    let Some(graph) = files.read_graph()? else {
        return Ok(Vec::new());
    };
    let mut items = Vec::new();
    for node in graph.graph.nodes {
        let Some(output) = files.read_latest(&node.id)? else {
            continue;
        };
        let path = PathBuf::from(&output.image);
        if let Some(item) = canvas_item(&node.id, &node.title, path) {
            items.push(item);
        }
    }
    Ok(items)
}

fn canvas_item(node_id: &str, title: &str, path: PathBuf) -> Option<CatalogItem> {
    if !path.is_file() {
        return None;
    }
    let extension = path.extension()?.to_str()?.to_string();
    let name = if title.trim().is_empty() {
        node_id.to_string()
    } else {
        format!("{} · {node_id}", title.trim())
    };
    let mut media = EncoderMedia::new(
        format!("{CANVAS_PREFIX}{node_id}"),
        EncoderMediaKind::Image,
        EncoderMediaSource::Canvas,
        node_id.to_string(),
        name,
    );
    media.group = CANVAS_GROUP.to_string();
    media.url = Some(encoder_url(&path));
    if let Some(format) = VideoFormat::from_extension(&extension) {
        media.kind = EncoderMediaKind::Video;
        let info = videos::probe(&path, format).ok();
        media.duration_ms = info.as_ref().map_or(0, |info| info.duration_ms);
        set_size(&mut media, info.map(|info| (info.width, info.height)));
    } else if ImageFormat::from_extension(&extension).is_some() {
        media.thumb.clone_from(&media.url);
        set_size(&mut media, image_size(&path));
    } else {
        return None;
    }
    Some(CatalogItem::plain(media, Some(path)))
}

fn matching_unit<'a>(
    units: &'a [UnitInfo],
    source_project: i64,
    current_project: i64,
    source: &UnitInfo,
) -> Option<&'a UnitInfo> {
    if source_project == current_project {
        return units.iter().find(|unit| unit.id == source.id);
    }
    let by_chapter = source.chapter_id.as_deref().and_then(|chapter| {
        units
            .iter()
            .find(|unit| unit.chapter_id.as_deref() == Some(chapter))
    });
    by_chapter.or_else(|| {
        units
            .iter()
            .find(|unit| source.no > 0 && unit.no == source.no)
    })
}

struct NarrationScope<'a> {
    input: &'a CatalogInput,
    files: EncoderFiles,
    units: &'a [UnitInfo],
}

fn narration_items(input: &CatalogInput, units: &[UnitInfo]) -> AppResult<Vec<CatalogItem>> {
    let scope = NarrationScope {
        input,
        files: EncoderFiles::new(&input.current_dir()),
        units,
    };
    let mut items = Vec::new();
    for source in input.narration_sources() {
        items.extend(project_narrations(&scope, source)?);
    }
    Ok(items)
}

fn project_narrations(
    scope: &NarrationScope<'_>,
    source: &ProjectSummary,
) -> AppResult<Vec<CatalogItem>> {
    let dir = scope.input.project_dir(source);
    let audiobook = AudiobookFiles::new(&dir);
    let mix = audiobook.mix()?;
    let source_units = project_units(&scope.input.workspace_dir, source, &dir)?;
    let script = ScriptFiles::new(&dir);
    let mut items = Vec::new();
    for info in &source_units {
        if !is_safe_id(&info.id) {
            continue;
        }
        let records = audiobook.read_unit(&info.id)?.audio;
        if records.is_empty() {
            continue;
        }
        let unit = ScriptUnit {
            blocks: script.read_unit(&info.id)?.blocks,
            ..ScriptUnit::default()
        };
        let Some(plan) = narration_plan(&unit, &records, &mix) else {
            continue;
        };
        let Some(stamps) = segment_stamps(&audiobook, &info.id, &plan) else {
            continue;
        };
        let signature = plan_signature(&plan, mix.vol, &stamps);
        let paths = scope.files.narration_paths(source.id, &info.id)?;
        let source_unit = NarrationUnit {
            project: source,
            info,
            matched: matching_unit(scope.units, source.id, scope.input.current.id, info),
        };
        let narration = NarrationSource {
            project_id: source.id,
            unit_id: info.id.clone(),
            audiobook: audiobook.clone(),
            plan,
            records,
            vol: mix.vol,
            signature,
            paths,
        };
        items.push(narration_item(&scope.files, &source_unit, narration));
    }
    Ok(items)
}

struct NarrationUnit<'a> {
    project: &'a ProjectSummary,
    info: &'a UnitInfo,
    matched: Option<&'a UnitInfo>,
}

fn narration_item(
    files: &EncoderFiles,
    unit: &NarrationUnit<'_>,
    narration: NarrationSource,
) -> CatalogItem {
    let id = format!(
        "{NARRATION_PREFIX}{}:{}",
        narration.project_id, narration.unit_id
    );
    let mut media = EncoderMedia::new(
        id,
        EncoderMediaKind::Audio,
        EncoderMediaSource::Audiobook,
        format!("{}:{}", narration.project_id, narration.unit_id),
        narration_name(unit.info.no, &unit.info.title),
    );
    media.group = format!("{AUDIOBOOK_GROUP} · {}", unit.project.name);
    media.unit_id = Some(
        unit.matched
            .map_or_else(|| unit.info.id.clone(), |matched| matched.id.clone()),
    );
    media.duration_ms = narration.plan.total_ms();
    let mut item = CatalogItem::plain(media, None);
    apply_prepared(files, &mut item, &narration);
    item.narration = Some(narration);
    item
}

fn narration_name(no: i64, title: &str) -> String {
    let lowered = title.trim_start().to_lowercase();
    if CHAPTER_WORDS.iter().any(|word| lowered.starts_with(word)) {
        title.trim().to_string()
    } else {
        format!("Chương {no} · {title}")
    }
}

pub fn prepared_meta(files: &EncoderFiles, narration: &NarrationSource) -> Option<NarrationMeta> {
    let paths = &narration.paths;
    let meta = files.read_narration_meta(paths)?;
    let valid = meta.signature == narration.signature && paths.wav.is_file() && paths.srt.is_file();
    valid.then_some(meta)
}

pub fn apply_prepared(files: &EncoderFiles, item: &mut CatalogItem, narration: &NarrationSource) {
    let Some(meta) = prepared_meta(files, narration) else {
        return;
    };
    item.media.duration_ms = meta.duration_ms;
    item.media.url = Some(encoder_url(&narration.paths.wav));
    item.media.peaks = Some(meta.peaks);
    item.file = Some(narration.paths.wav.clone());
    item.subtitles = Some(narration.paths.srt.clone());
}

fn library_items(workspace_dir: &Path) -> AppResult<Vec<CatalogItem>> {
    let db = Database::open_read_only(&workspace_dir.join(WORKSPACE_DB_FILE))?;
    let mut items = Vec::new();
    for image in images::list(db.connection()).map_err(voice_error)? {
        items.extend(library_image_item(workspace_dir, &image));
    }
    for sound in sounds::list(db.connection()).map_err(voice_error)? {
        items.push(sound_item(workspace_dir, &sound));
    }
    for video in videos::list(db.connection()).map_err(voice_error)? {
        items.push(video_item(workspace_dir, &video));
    }
    Ok(items)
}

fn library_image_item(workspace_dir: &Path, image: &LibraryImage) -> Option<CatalogItem> {
    let format = ImageFormat::from_extension(&image.ext)?;
    let mut media = EncoderMedia::new(
        format!("{LIBRARY_IMAGE_PREFIX}{}", image.id),
        EncoderMediaKind::Image,
        EncoderMediaSource::Library,
        image.id.to_string(),
        image.name.clone(),
    );
    media.group = IMAGE_GROUP.to_string();
    set_size(&mut media, Some((image.width, image.height)));
    let files = ImageFiles::new(workspace_dir.to_path_buf());
    let original = files.original_path(image.id, format);
    let thumb = files.thumb_path(image.id, format);
    media.url = Some(encoder_url(&original));
    media.thumb = Some(encoder_url(if thumb.is_file() {
        &thumb
    } else {
        &original
    }));
    Some(CatalogItem::plain(media, Some(original)))
}

fn sound_item(workspace_dir: &Path, sound: &LibrarySound) -> CatalogItem {
    let mut media = EncoderMedia::new(
        format!("{LIBRARY_SOUND_PREFIX}{}", sound.id),
        EncoderMediaKind::Audio,
        EncoderMediaSource::Library,
        sound.id.to_string(),
        sound.name.clone(),
    );
    media.group = SOUND_GROUP.to_string();
    media.duration_ms = sound.duration_ms;
    media.url = Some(scheme_url(SOUND_SCHEME, &sound.id.to_string()));
    let file = SoundFormat::from_extension(&sound.ext)
        .map(|format| SoundFiles::new(workspace_dir.to_path_buf()).original_path(sound.id, format));
    CatalogItem::plain(media, file)
}

fn video_item(workspace_dir: &Path, video: &LibraryVideo) -> CatalogItem {
    let mut media = EncoderMedia::new(
        format!("{LIBRARY_VIDEO_PREFIX}{}", video.id),
        EncoderMediaKind::Video,
        EncoderMediaSource::Library,
        video.id.to_string(),
        video.name.clone(),
    );
    media.group = VIDEO_GROUP.to_string();
    media.duration_ms = video.duration_ms;
    set_size(&mut media, Some((video.width, video.height)));
    media.url = Some(scheme_url(VIDEO_SCHEME, &video.id.to_string()));
    let files = VideoFiles::new(workspace_dir.to_path_buf());
    if video.has_poster {
        media.thumb = Some(encoder_url(&files.poster_path(video.id)));
    }
    let file =
        VideoFormat::from_extension(&video.ext).map(|format| files.original_path(video.id, format));
    CatalogItem::plain(media, file)
}

pub fn import_item(path: &Path) -> Option<CatalogItem> {
    let name = path.file_name()?.to_str()?.to_string();
    ImageFormat::from_extension(path.extension()?.to_str()?)?;
    let mut media = EncoderMedia::new(
        format!("{IMPORT_PREFIX}{name}"),
        EncoderMediaKind::Image,
        EncoderMediaSource::Import,
        name.clone(),
        name,
    );
    media.group = IMPORT_GROUP.to_string();
    let url = encoder_url(path);
    media.thumb = Some(url.clone());
    media.url = Some(url);
    set_size(&mut media, image_size(path));
    Some(CatalogItem::plain(media, Some(path.to_path_buf())))
}

fn import_items(files: &EncoderFiles) -> Vec<CatalogItem> {
    let Ok(entries) = fs::read_dir(files.media_dir()) else {
        return Vec::new();
    };
    let mut paths: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .collect();
    paths.sort();
    paths.iter().filter_map(|path| import_item(path)).collect()
}

pub fn image_size(path: &Path) -> Option<(u32, u32)> {
    ImageReader::open(path)
        .ok()?
        .with_guessed_format()
        .ok()?
        .into_dimensions()
        .ok()
}

fn set_size(media: &mut EncoderMedia, size: Option<(u32, u32)>) {
    media.width = size.map(|(width, _)| width);
    media.height = size.map(|(_, height)| height);
}

fn title_items() -> Vec<CatalogItem> {
    TITLES
        .iter()
        .map(|(id, name)| {
            let reference = id[TITLE_PREFIX.len()..].to_string();
            let mut media = EncoderMedia::new(
                (*id).to_string(),
                EncoderMediaKind::Title,
                EncoderMediaSource::Title,
                reference,
                (*name).to_string(),
            );
            media.group = TITLE_GROUP.to_string();
            CatalogItem::plain(media, None)
        })
        .collect()
}

fn effect_items() -> Vec<CatalogItem> {
    let mut media = EncoderMedia::new(
        SPECTRUM_MEDIA.to_string(),
        EncoderMediaKind::Spectrum,
        EncoderMediaSource::Effect,
        SPECTRUM_MEDIA[EFFECT_PREFIX.len()..].to_string(),
        SPECTRUM_NAME.to_string(),
    );
    media.group = EFFECT_GROUP.to_string();
    vec![CatalogItem::plain(media, None)]
}

pub fn build_catalog(input: &CatalogInput) -> AppResult<Vec<CatalogItem>> {
    let current_dir = input.current_dir();
    let units = project_units(&input.workspace_dir, &input.current, &current_dir)?;
    let mut items: Vec<CatalogItem> = story_frames(&current_dir, &units)?
        .into_iter()
        .map(story_item)
        .collect();
    items.extend(canvas_items(&current_dir)?);
    items.extend(narration_items(input, &units)?);
    items.extend(import_items(&EncoderFiles::new(&current_dir)));
    items.extend(library_items(&input.workspace_dir)?);
    items.extend(title_items());
    items.extend(effect_items());
    Ok(items)
}
