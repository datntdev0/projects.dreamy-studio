use crate::features::library::images;
use crate::features::library::images::ImageFiles;
use crate::features::library::models::LibraryImage;
use crate::features::library::models::LibrarySound;
use crate::features::library::models::LibraryVideo;
use crate::features::library::sounds;
use crate::features::library::sounds::SoundFiles;
use crate::features::library::videos;
use crate::features::library::videos::VideoFiles;
use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::files::NarrationPaths;
use crate::features::postproduction::exporter::mixdown::segment_stamps;
use crate::features::postproduction::exporter::models::ExporterFrame;
use crate::features::postproduction::exporter::models::ExporterMedia;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::models::ExporterMediaSource;
use crate::features::postproduction::exporter::models::NarrationMeta;
use crate::features::postproduction::exporter::narration::NarrationPlan;
use crate::features::postproduction::exporter::narration::narration_plan;
use crate::features::postproduction::exporter::narration::plan_signature;
use crate::features::postproduction::exporter::spectrum_shape::SpectrumShape;
use crate::features::postproduction::exporter::storyboard::StoryReel;
use crate::features::postproduction::exporter::storyboard::StoryShot;
use crate::features::postproduction::exporter::storyboard::story_reels;
use crate::features::postproduction::exporter::urls::SOUND_SCHEME;
use crate::features::postproduction::exporter::urls::VIDEO_SCHEME;
use crate::features::postproduction::exporter::urls::exporter_url;
use crate::features::postproduction::exporter::urls::scheme_url;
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

pub const STORYBOOK_PREFIX: &str = "bk:";
pub const CANVAS_PREFIX: &str = "cv:";
pub const NARRATION_PREFIX: &str = "ab:";
pub const LIBRARY_IMAGE_PREFIX: &str = "lib:image:";
pub const LIBRARY_SOUND_PREFIX: &str = "lib:sound:";
pub const LIBRARY_VIDEO_PREFIX: &str = "lib:video:";
pub const IMPORT_PREFIX: &str = "imp:";
pub const TITLE_PREFIX: &str = "title:";
pub const EFFECT_PREFIX: &str = "fx:";
pub const SPECTRUM_PREFIX: &str = "fx:spectrum:";

const TITLE_GROUP: &str = "Titles";
const EFFECT_GROUP: &str = "Audio spectrum";
const IMAGE_GROUP: &str = "Library images";
const IMPORT_GROUP: &str = "Imported images";
const SOUND_GROUP: &str = "Library sounds";
const VIDEO_GROUP: &str = "Library videos";
const CANVAS_GROUP: &str = "Canvas";
const STORYBOOK_GROUP: &str = "Storybook";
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
    pub chapters: Option<[i64; 2]>,
}

#[derive(Debug, Clone)]
pub struct NarrationSource {
    pub project_id: i64,
    pub unit_id: String,
    pub audiobook: AudiobookFiles,
    pub plan: NarrationPlan,
    pub records: BTreeMap<String, AudioRecord>,
    pub signature: String,
    pub paths: NarrationPaths,
}

#[derive(Debug, Clone)]
pub struct CatalogItem {
    pub media: ExporterMedia,
    pub file: Option<PathBuf>,
    pub subtitles: Option<PathBuf>,
    pub narration: Option<NarrationSource>,
    pub shots: Vec<StoryShot>,
}

impl CatalogItem {
    fn plain(media: ExporterMedia, file: Option<PathBuf>) -> Self {
        Self {
            media,
            file,
            subtitles: None,
            narration: None,
            shots: Vec::new(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct CatalogInput {
    pub workspace_dir: PathBuf,
    pub current: ProjectSummary,
}

impl CatalogInput {
    pub fn project_dir(&self, project: &ProjectSummary) -> PathBuf {
        self.workspace_dir.join(&project.folder)
    }

    pub fn current_dir(&self) -> PathBuf {
        self.project_dir(&self.current)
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
        chapters: chapter_span(&unit),
        id: unit.id,
        chapter_id: unit.chapter_id,
        no: unit.no,
    }
}

fn chapter_span(unit: &ScriptUnit) -> Option<[i64; 2]> {
    if unit.chapter_id.is_some() {
        return Some([unit.no, unit.no]);
    }
    unit.chs.or_else(|| unit.ch.map(|ch| [ch, ch]))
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

fn story_frame(shot: &StoryShot) -> ExporterFrame {
    ExporterFrame {
        start_ms: shot.start_ms,
        end_ms: shot.end_ms,
        url: exporter_url(&shot.path),
    }
}

fn story_item(reel: StoryReel) -> CatalogItem {
    let mut media = ExporterMedia::new(
        reel.media_id(),
        ExporterMediaKind::Video,
        ExporterMediaSource::Storybook,
        reel.unit.id.clone(),
        chapter_name(reel.unit.no, &reel.unit.title),
    );
    media.group = STORYBOOK_GROUP.to_string();
    media.unit_id = Some(reel.unit.id.clone());
    media.duration_ms = reel.total_ms;
    media.frames = Some(reel.shots.iter().map(story_frame).collect());
    if let Some(first) = reel.shots.first() {
        media.thumb = Some(exporter_url(&first.path));
        set_size(&mut media, image_size(&first.path));
    }
    let mut item = CatalogItem::plain(media, None);
    item.shots = reel.shots;
    item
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
    let mut media = ExporterMedia::new(
        format!("{CANVAS_PREFIX}{node_id}"),
        ExporterMediaKind::Image,
        ExporterMediaSource::Canvas,
        node_id.to_string(),
        name,
    );
    media.group = CANVAS_GROUP.to_string();
    media.url = Some(exporter_url(&path));
    if let Some(format) = VideoFormat::from_extension(&extension) {
        media.kind = ExporterMediaKind::Video;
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

fn narration_items(input: &CatalogInput, units: &[UnitInfo]) -> AppResult<Vec<CatalogItem>> {
    let dir = input.current_dir();
    let files = ExporterFiles::new(&dir);
    let audiobook = AudiobookFiles::new(&dir);
    let script = ScriptFiles::new(&dir);
    let mut items = Vec::new();
    for info in units {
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
        let Some(plan) = narration_plan(&unit, &records) else {
            continue;
        };
        let Some(stamps) = segment_stamps(&audiobook, &info.id, &plan) else {
            continue;
        };
        let signature = plan_signature(&plan, &stamps);
        let narration = NarrationSource {
            project_id: input.current.id,
            unit_id: info.id.clone(),
            audiobook: audiobook.clone(),
            plan,
            records,
            signature,
            paths: files.narration_paths(input.current.id, &info.id)?,
        };
        items.push(narration_item(&files, info, narration));
    }
    Ok(items)
}

fn narration_item(
    files: &ExporterFiles,
    info: &UnitInfo,
    narration: NarrationSource,
) -> CatalogItem {
    let id = format!(
        "{NARRATION_PREFIX}{}:{}",
        narration.project_id, narration.unit_id
    );
    let mut media = ExporterMedia::new(
        id,
        ExporterMediaKind::Audio,
        ExporterMediaSource::Audiobook,
        format!("{}:{}", narration.project_id, narration.unit_id),
        chapter_name(info.no, &info.title),
    );
    media.group = AUDIOBOOK_GROUP.to_string();
    media.unit_id = Some(info.id.clone());
    media.duration_ms = narration.plan.total_ms();
    let mut item = CatalogItem::plain(media, None);
    apply_prepared(files, &mut item, &narration);
    item.narration = Some(narration);
    item
}

fn chapter_name(no: i64, title: &str) -> String {
    let lowered = title.trim_start().to_lowercase();
    if CHAPTER_WORDS.iter().any(|word| lowered.starts_with(word)) {
        title.trim().to_string()
    } else {
        format!("Chương {no} · {title}")
    }
}

pub fn prepared_meta(files: &ExporterFiles, narration: &NarrationSource) -> Option<NarrationMeta> {
    let paths = &narration.paths;
    let meta = files.read_narration_meta(paths)?;
    let valid = meta.signature == narration.signature && paths.wav.is_file() && paths.srt.is_file();
    valid.then_some(meta)
}

pub fn apply_prepared(files: &ExporterFiles, item: &mut CatalogItem, narration: &NarrationSource) {
    let Some(meta) = prepared_meta(files, narration) else {
        return;
    };
    item.media.duration_ms = meta.duration_ms;
    item.media.url = Some(exporter_url(&narration.paths.wav));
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
    let mut media = ExporterMedia::new(
        format!("{LIBRARY_IMAGE_PREFIX}{}", image.id),
        ExporterMediaKind::Image,
        ExporterMediaSource::Library,
        image.id.to_string(),
        image.name.clone(),
    );
    media.group = IMAGE_GROUP.to_string();
    set_size(&mut media, Some((image.width, image.height)));
    let files = ImageFiles::new(workspace_dir.to_path_buf());
    let original = files.original_path(image.id, format);
    let thumb = files.thumb_path(image.id, format);
    media.url = Some(exporter_url(&original));
    media.thumb = Some(exporter_url(if thumb.is_file() {
        &thumb
    } else {
        &original
    }));
    Some(CatalogItem::plain(media, Some(original)))
}

fn sound_item(workspace_dir: &Path, sound: &LibrarySound) -> CatalogItem {
    let mut media = ExporterMedia::new(
        format!("{LIBRARY_SOUND_PREFIX}{}", sound.id),
        ExporterMediaKind::Audio,
        ExporterMediaSource::Library,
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
    let mut media = ExporterMedia::new(
        format!("{LIBRARY_VIDEO_PREFIX}{}", video.id),
        ExporterMediaKind::Video,
        ExporterMediaSource::Library,
        video.id.to_string(),
        video.name.clone(),
    );
    media.group = VIDEO_GROUP.to_string();
    media.duration_ms = video.duration_ms;
    set_size(&mut media, Some((video.width, video.height)));
    media.url = Some(scheme_url(VIDEO_SCHEME, &video.id.to_string()));
    let files = VideoFiles::new(workspace_dir.to_path_buf());
    if video.has_poster {
        media.thumb = Some(exporter_url(&files.poster_path(video.id)));
    }
    let file =
        VideoFormat::from_extension(&video.ext).map(|format| files.original_path(video.id, format));
    CatalogItem::plain(media, file)
}

pub fn import_item(path: &Path) -> Option<CatalogItem> {
    let name = path.file_name()?.to_str()?.to_string();
    ImageFormat::from_extension(path.extension()?.to_str()?)?;
    let mut media = ExporterMedia::new(
        format!("{IMPORT_PREFIX}{name}"),
        ExporterMediaKind::Image,
        ExporterMediaSource::Import,
        name.clone(),
        name,
    );
    media.group = IMPORT_GROUP.to_string();
    let url = exporter_url(path);
    media.thumb = Some(url.clone());
    media.url = Some(url);
    set_size(&mut media, image_size(path));
    Some(CatalogItem::plain(media, Some(path.to_path_buf())))
}

fn import_items(files: &ExporterFiles) -> Vec<CatalogItem> {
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

fn set_size(media: &mut ExporterMedia, size: Option<(u32, u32)>) {
    media.width = size.map(|(width, _)| width);
    media.height = size.map(|(_, height)| height);
}

fn title_items() -> Vec<CatalogItem> {
    TITLES
        .iter()
        .map(|(id, name)| {
            let reference = id[TITLE_PREFIX.len()..].to_string();
            let mut media = ExporterMedia::new(
                (*id).to_string(),
                ExporterMediaKind::Title,
                ExporterMediaSource::Title,
                reference,
                (*name).to_string(),
            );
            media.group = TITLE_GROUP.to_string();
            CatalogItem::plain(media, None)
        })
        .collect()
}

fn spectrum_item(shape: SpectrumShape) -> CatalogItem {
    let mut media = ExporterMedia::new(
        format!("{SPECTRUM_PREFIX}{}", shape.id()),
        ExporterMediaKind::Spectrum,
        ExporterMediaSource::Effect,
        shape.id().to_string(),
        format!("Audio spectrum · {}", shape.label()),
    );
    media.group = EFFECT_GROUP.to_string();
    let (width, height) = shape.size();
    set_size(&mut media, Some((width as u32, height as u32)));
    CatalogItem::plain(media, None)
}

pub fn build_catalog(input: &CatalogInput) -> AppResult<Vec<CatalogItem>> {
    let current_dir = input.current_dir();
    let units = project_units(&input.workspace_dir, &input.current, &current_dir)?;
    let mut items: Vec<CatalogItem> = story_reels(&current_dir, &units)?
        .into_iter()
        .map(story_item)
        .collect();
    items.extend(canvas_items(&current_dir)?);
    items.extend(narration_items(input, &units)?);
    items.extend(import_items(&ExporterFiles::new(&current_dir)));
    items.extend(library_items(&input.workspace_dir)?);
    items.extend(title_items());
    items.extend(SpectrumShape::ALL.into_iter().map(spectrum_item));
    Ok(items)
}
