use crate::commands::project::run_blocking;
use crate::features::canvas::models::CanvasGraph;
use crate::features::canvas::service::CanvasWorkspace;
use crate::features::library::images::ImageFormat;
use crate::features::project::models::ProjectResult;
use crate::features::project::service::ProjectService;
use crate::features::workspace::session::WorkspaceSession;
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use tauri::AppHandle;
use tauri::Manager;
use tauri::Runtime;
use tauri::http::Method;
use tauri::http::Request;
use tauri::http::Response;
use tauri::http::StatusCode;

pub const CANVAS_MEDIA_SCHEME: &str = "dreamy-canvas";

fn canvas(service: &ProjectService, session: &WorkspaceSession) -> ProjectResult<CanvasWorkspace> {
    Ok(CanvasWorkspace::new(service.open(session)?))
}

pub fn get_canvas(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
) -> ProjectResult<CanvasGraph> {
    canvas(service, session)?.get(project_id)
}

pub fn save_canvas(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    graph: CanvasGraph,
) -> ProjectResult<()> {
    canvas(service, session)?.save(project_id, graph)
}

pub fn canvas_result(
    service: &ProjectService,
    session: &WorkspaceSession,
    project_id: i64,
    node_id: String,
) -> ProjectResult<Option<Value>> {
    canvas(service, session)?.node_result(project_id, &node_id)
}

#[tauri::command]
pub async fn canvas_get<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
) -> ProjectResult<CanvasGraph> {
    run_blocking(app, move |service, session| {
        get_canvas(service, session, project_id)
    })
    .await
}

#[tauri::command]
pub async fn canvas_save<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    graph: CanvasGraph,
) -> ProjectResult<()> {
    run_blocking(app, move |service, session| {
        save_canvas(service, session, project_id, graph)
    })
    .await
}

#[tauri::command]
pub async fn canvas_node_result<R: Runtime>(
    app: AppHandle<R>,
    project_id: i64,
    node_id: String,
) -> ProjectResult<Option<Value>> {
    run_blocking(app, move |service, session| {
        canvas_result(service, session, project_id, node_id)
    })
    .await
}

pub fn respond_media<R: Runtime>(
    app: &AppHandle<R>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let Some(path) = media_path(request.uri().path()) else {
        return media_status(StatusCode::NOT_FOUND);
    };
    let service = app.state::<ProjectService>();
    let session = app.state::<WorkspaceSession>();
    let Some(file) = canvas(&service, &session)
        .ok()
        .and_then(|canvas| canvas.media_file(&path))
    else {
        return media_status(StatusCode::NOT_FOUND);
    };
    let Some(mime) = file
        .extension()
        .and_then(|extension| extension.to_str())
        .and_then(ImageFormat::from_extension)
        .map(ImageFormat::mime)
    else {
        return media_status(StatusCode::UNSUPPORTED_MEDIA_TYPE);
    };
    let Ok(bytes) = fs::read(&file) else {
        return media_status(StatusCode::NOT_FOUND);
    };
    Response::builder()
        .status(StatusCode::OK)
        .header("Content-Type", mime)
        .header("Content-Length", bytes.len().to_string())
        .header("Access-Control-Allow-Origin", "*")
        .body(if request.method() == Method::HEAD {
            Vec::new()
        } else {
            bytes
        })
        .expect("canvas media response is valid")
}

fn media_status(status: StatusCode) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Access-Control-Allow-Origin", "*")
        .body(Vec::new())
        .expect("canvas media response is valid")
}

fn media_path(path: &str) -> Option<PathBuf> {
    let decoded = percent_decode(path.strip_prefix('/')?)?;
    (!decoded.is_empty()).then(|| PathBuf::from(decoded))
}

fn percent_decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let hex = std::str::from_utf8(bytes.get(index + 1..index + 3)?).ok()?;
            decoded.push(u8::from_str_radix(hex, 16).ok()?);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).ok()
}
