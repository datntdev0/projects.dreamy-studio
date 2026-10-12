use flate2::Compression;
use flate2::write::GzEncoder;
use serde_json::json;
use sha2::Digest;
use sha2::Sha256;
use std::fs;
use std::io::Cursor;
use std::io::Write;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use tiny_http::Response;
use tiny_http::Server;
use uuid::Uuid;
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

use crate::infra::startup::manifest::ManifestItem;
use crate::shared::config::AppConfig;
use crate::shared::config::ConfigInput;
use crate::shared::env::STUDIO_DATA_DIR_VAR;

pub struct Route {
    pub path: String,
    pub status: u16,
    pub body: Vec<u8>,
}

impl Route {
    pub fn ok(path: &str, body: &[u8]) -> Self {
        Self {
            path: path.to_string(),
            status: 200,
            body: body.to_vec(),
        }
    }

    pub fn status(path: &str, status: u16) -> Self {
        Self {
            path: path.to_string(),
            status,
            body: Vec::new(),
        }
    }
}

pub struct TempDir {
    path: PathBuf,
}

impl TempDir {
    pub fn new() -> Self {
        let path = std::env::temp_dir().join(format!("dreamy-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&path).unwrap();
        Self { path }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

pub struct FileServer {
    server: Arc<Server>,
    base: String,
}

impl FileServer {
    pub fn start(routes: Vec<Route>) -> Self {
        let server = Arc::new(Server::http("127.0.0.1:0").unwrap());
        let base = format!("http://{}", server.server_addr().to_ip().unwrap());
        let worker = Arc::clone(&server);
        std::thread::spawn(move || serve(&worker, &routes));
        Self { server, base }
    }

    pub fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base)
    }
}

impl Drop for FileServer {
    fn drop(&mut self) {
        self.server.unblock();
    }
}

pub fn config_in(root: &Path) -> AppConfig {
    let value = root.to_string_lossy().into_owned();
    let variable = move |name: &str| (name == STUDIO_DATA_DIR_VAR).then(|| value.clone());
    AppConfig::resolve(ConfigInput {
        install_dir: root,
        text: None,
        source: None,
        variable: &variable,
    })
}

pub fn digest_of(body: &[u8]) -> String {
    format!("{:x}", Sha256::digest(body))
}

pub fn raw_item(id: &str, group: &str, url: &str, body: &[u8]) -> ManifestItem {
    serde_json::from_value(json!({
        "id": id,
        "group": group,
        "version": "1.0.0",
        "build": "test",
        "file": format!("{id}.bin"),
        "urls": [url],
        "sha256": digest_of(body),
        "size": body.len(),
        "format": "raw",
        "root": "",
        "entry": format!("{id}.exe"),
    }))
    .unwrap()
}

pub fn zip_bytes(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, body) in entries {
        writer
            .start_file(*name, SimpleFileOptions::default())
            .unwrap();
        writer.write_all(body).unwrap();
    }
    writer.finish().unwrap().into_inner()
}

pub fn packed_item(
    id: &str,
    group: &str,
    format: &str,
    url: &str,
    archive: &[u8],
    root: &str,
) -> ManifestItem {
    serde_json::from_value(json!({
        "id": id,
        "group": group,
        "version": "1.0.0",
        "build": "test",
        "file": format!("{id}.{format}"),
        "urls": [url],
        "sha256": digest_of(archive),
        "size": archive.len(),
        "format": format,
        "root": root,
        "entry": format!("{id}.exe"),
    }))
    .unwrap()
}

pub fn tar_gz_bytes(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut builder = tar::Builder::new(Vec::new());
    for (name, body) in entries {
        let mut header = tar::Header::new_gnu();
        header.set_size(body.len() as u64);
        header.set_mode(0o644);
        header.set_entry_type(tar::EntryType::Regular);
        header.as_old_mut().name[..name.len()].copy_from_slice(name.as_bytes());
        header.set_cksum();
        builder.append(&header, *body).unwrap();
    }
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(&builder.into_inner().unwrap()).unwrap();
    encoder.finish().unwrap()
}

fn serve(server: &Server, routes: &[Route]) {
    for request in server.incoming_requests() {
        let route = routes.iter().find(|route| route.path == request.url());
        let response = match route {
            Some(route) => Response::from_data(route.body.clone()).with_status_code(route.status),
            None => Response::from_data(Vec::new()).with_status_code(404),
        };
        let _ = request.respond(response);
    }
}
