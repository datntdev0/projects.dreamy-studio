use crate::features::postproduction::exporter::catalog::CatalogItem;
use crate::features::postproduction::exporter::files::ExporterFiles;
use crate::features::postproduction::exporter::models::ExporterMediaKind;
use crate::features::postproduction::exporter::peaks;
use crate::shared::ffmpeg;
use std::path::Path;

const STREAM_MARK: &str = "Stream #";
const AUDIO_MARK: &str = "Audio:";

fn reports_audio(report: &str) -> bool {
    report
        .lines()
        .any(|line| line.contains(STREAM_MARK) && line.contains(AUDIO_MARK))
}

pub fn has_audio_stream(files: &ExporterFiles, file: &Path) -> bool {
    let key = peaks::cache_key(file);
    if let Some(cached) = files.read_audio_flag(&key) {
        return cached;
    }
    let Ok(report) = ffmpeg::stream_report(file) else {
        return false;
    };
    let found = reports_audio(&report);
    let _ = files.write_audio_flag(&key, found);
    found
}

pub fn fill_audio_flag(files: &ExporterFiles, item: &mut CatalogItem) {
    let media = &item.media;
    let probeable =
        media.kind == ExporterMediaKind::Video && !media.missing && media.frames.is_none();
    if let (true, Some(file)) = (probeable, item.file.as_deref()) {
        item.media.has_audio = has_audio_stream(files, file);
    }
}
