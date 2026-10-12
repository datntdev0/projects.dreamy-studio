use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use crate::models::media::image::ImageFormat;
use crate::models::media::sound::SoundFormat;
use crate::models::media::stream::StreamChunk;
use crate::models::media::video::VideoFormat;
use crate::protocols::media::media_path;
use crate::protocols::stream::chunk_response;
use crate::protocols::stream::not_found;
use crate::protocols::stream::options;
use crate::protocols::stream::parse_range;
use crate::protocols::stream::range_not_satisfiable;
use crate::shared::files::read_range;
use std::fs;
use std::path::Path;
use std::path::PathBuf;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::http::Method;
use tauri::http::Request;
use tauri::http::Response;
use tauri::http::StatusCode;
use tauri::http::header::RANGE;

const SERVED_DIRS: [&str; 2] = ["projects", "library"];
const MAX_CHUNK: u64 = 8 * 1024 * 1024;
const M4A_MIME: &str = "audio/mp4";

pub fn respond_exporter<R: Runtime>(
    app: &AppHandle<R>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    if request.method() == Method::OPTIONS {
        return options();
    }
    let Some(file) = requested_file(app, request.uri().path()) else {
        return not_found();
    };
    let Some(mime) = mime_of(&file) else {
        return status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    };
    let Ok(total) = fs::metadata(&file).map(|meta| meta.len()) else {
        return not_found();
    };
    if total == 0 {
        return not_found();
    }
    let range = match request.headers().get(RANGE) {
        Some(header) => match header
            .to_str()
            .ok()
            .and_then(|value| parse_range(value, total))
        {
            Some((start, end)) => Some((start, end.min(start + MAX_CHUNK - 1))),
            None => return range_not_satisfiable(total),
        },
        None => None,
    };
    let (start, end) = range.unwrap_or((0, total - 1));
    let Ok(bytes) = read_range(&file, start, end - start + 1) else {
        return not_found();
    };
    let chunk = StreamChunk {
        mime: mime.to_string(),
        total,
        start,
        end,
        bytes,
    };
    chunk_response(&request, range.is_some(), chunk)
}

fn status(code: StatusCode) -> Response<Vec<u8>> {
    Response::builder()
        .status(code)
        .header("Access-Control-Allow-Origin", "*")
        .body(Vec::new())
        .expect("exporter response is valid")
}

fn requested_file<R: Runtime>(app: &AppHandle<R>, uri_path: &str) -> Option<PathBuf> {
    let path = media_path(uri_path)?;
    let service = app.state::<ProjectService>();
    let session = app.state::<WorkspaceSession>();
    let workspace = service.open(&session).ok()?;
    served_file(workspace.dir(), &path)
}

fn served_file(workspace_dir: &Path, path: &Path) -> Option<PathBuf> {
    let file = fs::canonicalize(path).ok()?;
    let inside = SERVED_DIRS.iter().any(|name| {
        fs::canonicalize(workspace_dir.join(name)).is_ok_and(|root| file.starts_with(root))
    });
    (inside && file.is_file()).then_some(file)
}

fn mime_of(file: &Path) -> Option<&'static str> {
    let extension = file.extension()?.to_str()?;
    if extension.eq_ignore_ascii_case("m4a") {
        return Some(M4A_MIME);
    }
    ImageFormat::from_extension(extension)
        .map(ImageFormat::mime)
        .or_else(|| SoundFormat::from_extension(extension).map(SoundFormat::mime))
        .or_else(|| VideoFormat::from_extension(extension).map(VideoFormat::mime))
}
