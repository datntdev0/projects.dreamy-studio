use crate::features::library::images::IMAGE_MAX_BYTES;
use crate::features::novel::files::write_atomic;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use crate::models::media::image::ImageFormat;
use sha2::Digest;
use sha2::Sha256;
use std::ffi::OsStr;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

const STEM_MAX: usize = 48;
const HASH_LENGTH: usize = 10;
const STEM_FALLBACK: &str = "image";
const STEM_SEPARATOR: char = '-';

struct Source {
    bytes: Vec<u8>,
    format: ImageFormat,
    stem: String,
}

fn read_source(path: &Path) -> AppResult<Source> {
    if !path.is_file() {
        return Err(AppError::not_found(format!(
            "file {} does not exist",
            path.display()
        )));
    }
    let format = path
        .extension()
        .and_then(OsStr::to_str)
        .and_then(ImageFormat::from_extension)
        .ok_or_else(|| {
            AppError::invalid(format!("file {} is not a supported image", path.display()))
        })?;
    let bytes = fs::read(path)?;
    if bytes.len() > IMAGE_MAX_BYTES || !format.matches(&bytes) {
        return Err(AppError::invalid(format!(
            "file {} is not a valid image or is too large",
            path.display()
        )));
    }
    Ok(Source {
        bytes,
        format,
        stem: sanitized_stem(path),
    })
}

fn sanitized_stem(path: &Path) -> String {
    let raw = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default();
    let mapped: String = raw
        .chars()
        .map(|character| {
            if character.is_alphanumeric() || character == '_' {
                character
            } else {
                STEM_SEPARATOR
            }
        })
        .collect();
    let parts: Vec<&str> = mapped
        .split(STEM_SEPARATOR)
        .filter(|part| !part.is_empty())
        .collect();
    let joined: String = parts
        .join(&STEM_SEPARATOR.to_string())
        .chars()
        .take(STEM_MAX)
        .collect();
    if joined.is_empty() {
        STEM_FALLBACK.to_string()
    } else {
        joined
    }
}

fn short_hash(bytes: &[u8]) -> String {
    let digest = format!("{:x}", Sha256::digest(bytes));
    digest[..HASH_LENGTH].to_string()
}

fn existing_copy(dir: &Path, hash: &str) -> Option<PathBuf> {
    let suffix = format!("{STEM_SEPARATOR}{hash}");
    fs::read_dir(dir)
        .ok()?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .find(|path| {
            path.file_stem()
                .and_then(OsStr::to_str)
                .is_some_and(|stem| stem.ends_with(&suffix))
        })
}

fn store(dir: &Path, source: &Source) -> AppResult<PathBuf> {
    let hash = short_hash(&source.bytes);
    if let Some(existing) = existing_copy(dir, &hash) {
        return Ok(existing);
    }
    let name = format!(
        "{}{STEM_SEPARATOR}{hash}.{}",
        source.stem,
        source.format.extension()
    );
    let target = dir.join(name);
    write_atomic(&target, &source.bytes)?;
    Ok(target)
}

pub fn import_images(dir: &Path, paths: &[String]) -> AppResult<Vec<PathBuf>> {
    let sources = paths
        .iter()
        .map(|path| read_source(Path::new(path)))
        .collect::<AppResult<Vec<Source>>>()?;
    fs::create_dir_all(dir)?;
    let mut stored: Vec<PathBuf> = Vec::new();
    for source in &sources {
        let path = store(dir, source)?;
        if !stored.contains(&path) {
            stored.push(path);
        }
    }
    Ok(stored)
}
