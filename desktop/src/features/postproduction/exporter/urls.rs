use std::path::Path;

pub const EXPORTER_SCHEME: &str = "dreamy-exporter";
pub const SOUND_SCHEME: &str = "dreamy-sound";
pub const VIDEO_SCHEME: &str = "dreamy-video";

const UNRESERVED_MARKS: &[u8] = b"-_.!~*'()";

pub fn exporter_url(path: &Path) -> String {
    scheme_url(EXPORTER_SCHEME, &path.to_string_lossy())
}

pub fn scheme_url(scheme: &str, value: &str) -> String {
    let encoded = percent_encode(value);
    if cfg!(any(windows, target_os = "android")) {
        format!("http://{scheme}.localhost/{encoded}")
    } else {
        format!("{scheme}://localhost/{encoded}")
    }
}

pub fn file_url(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let plain = text.trim_start_matches("//?/");
    let encoded: Vec<String> = plain.split('/').map(percent_encode).collect();
    let joined = encoded.join("/");
    if joined.starts_with('/') {
        format!("file://localhost{joined}")
    } else {
        format!("file://localhost/{joined}")
    }
}

fn percent_encode(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len() * 2);
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || UNRESERVED_MARKS.contains(&byte) {
            encoded.push(char::from(byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}
