use crate::features::novel::epub;
use crate::features::novel::epub::BookCover;
use crate::features::novel::epub::BookExport;
use crate::features::novel::epub::EpubBook;
use crate::features::novel::epub::EpubChapter;
use crate::features::novel::extras::Attachment;
use crate::features::novel::extras::LinkedChapter;
use crate::features::novel::extras::attachments;
use crate::features::novel::files::COVER_MAX_BYTES;
use crate::features::novel::files::NovelFiles;
use crate::features::novel::models::ChapterRow;
use crate::features::novel::models::InspectEvent;
use crate::features::novel::models::InspectSink;
use crate::features::novel::models::InspectStatus;
use crate::features::novel::models::InspectStep;
use crate::features::novel::models::NovelError;
use crate::features::novel::models::NovelErrorCode;
use crate::features::novel::models::NovelResult;
use crate::features::novel::models::PackageSummary;
use crate::features::novel::repository::NovelRow;
use crate::features::novel::service::normalize_chapter_text;
use crate::features::novel::service::word_count;
use crate::models::media::image::CoverKind;
use crate::shared::tags::MAX_TAGS;
use crate::shared::tags::normalize_tag;
use std::ffi::OsString;
use std::fs;
use std::fs::File;
use std::io::Read;
use std::io::Seek;
use std::io::Write;
use std::path::Path;
use std::path::PathBuf;
use uuid::Uuid;
use zip::CompressionMethod;
use zip::ZipArchive;
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

pub const MAX_CHAPTERS: usize = 10_000;
pub const MAX_ENTRY_BYTES: u64 = 5 * 1024 * 1024;
pub const MAX_TOTAL_BYTES: u64 = 256 * 1024 * 1024;
pub const CHAPTERS_PREFIX: &str = "chapters/";
pub const PACKAGE_EXTENSION: &str = "epub";

const FALLBACK_LANG: &str = "en";
const MIN_NUMBER_WIDTH: usize = 3;
const MODIFIED_FORMAT: &str = "%Y-%m-%dT%H:%M:%SZ";
const PART_SUFFIX: &str = ".part";
const PACKAGE_LANGS: [(&str, &str); 5] = [
    ("en", "EN"),
    ("vi", "VI"),
    ("zh", "ZH"),
    ("ja", "JA"),
    ("ko", "KO"),
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackageChapter {
    pub file: String,
    pub title: String,
    pub word_count: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackageCover {
    pub entry: String,
    pub kind: CoverKind,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedPackage {
    pub title: String,
    pub name: String,
    pub author: String,
    pub lang: String,
    pub description: String,
    pub tags: Vec<String>,
    pub chapters: Vec<PackageChapter>,
    pub cover: Option<PackageCover>,
}

impl ValidatedPackage {
    pub fn summary(&self) -> PackageSummary {
        PackageSummary {
            title: self.title.clone(),
            name: self.name.clone(),
            author: self.author.clone(),
            lang: self.lang.clone(),
            description: self.description.clone(),
            tags: self.tags.clone(),
            chapter_count: self.chapters.len(),
            word_count: self.chapters.iter().map(|chapter| chapter.word_count).sum(),
            has_cover: self.cover.is_some(),
            cover: None,
        }
    }
}

struct Outcome<T> {
    value: T,
    status: InspectStatus,
    detail: Option<String>,
}

impl<T> Outcome<T> {
    fn ok(value: T, detail: Option<String>) -> Self {
        Self {
            value,
            status: InspectStatus::Ok,
            detail,
        }
    }

    fn warn(value: T, detail: String) -> Self {
        Self {
            value,
            status: InspectStatus::Warn,
            detail: Some(detail),
        }
    }
}

pub struct PackageReader<R: Read + Seek> {
    archive: ZipArchive<R>,
}

impl<R: Read + Seek> PackageReader<R> {
    pub fn read_chapter_text(&mut self, file: &str) -> NovelResult<String> {
        let bytes = read_entry(&mut self.archive, file, MAX_ENTRY_BYTES)?;
        decode_chapter(file, bytes)
    }

    pub fn restore_attachments(&mut self, attachments: &[Attachment]) -> NovelResult<()> {
        for attachment in attachments {
            if self.archive.index_for_name(&attachment.entry).is_none() {
                continue;
            }
            let bytes = read_entry(&mut self.archive, &attachment.entry, MAX_ENTRY_BYTES)?;
            attachment.restore(&bytes)?;
        }
        Ok(())
    }

    pub fn read_cover(&mut self, cover: &PackageCover) -> NovelResult<Vec<u8>> {
        let bytes = read_entry(&mut self.archive, &cover.entry, COVER_MAX_BYTES as u64)?;
        if !cover.kind.matches(&bytes) {
            return Err(NovelError::new(
                NovelErrorCode::CoverInvalid,
                format!("cover {} does not match its image type", cover.entry),
            ));
        }
        Ok(bytes)
    }
}

pub fn check_package_path(path: &Path) -> NovelResult<()> {
    let metadata = std::fs::metadata(path).map_err(|error| {
        NovelError::new(
            NovelErrorCode::PackageFormat,
            format!("cannot read {}: {error}", path.display()),
        )
    })?;
    if !metadata.is_file() {
        return Err(NovelError::new(
            NovelErrorCode::PackageFormat,
            format!("{} is not a file", path.display()),
        ));
    }
    if !has_package_extension(path) {
        return Err(NovelError::new(
            NovelErrorCode::PackageFormat,
            "package must be an .epub file",
        ));
    }
    Ok(())
}

fn has_package_extension(path: &Path) -> bool {
    let extension = match path.extension().and_then(|value| value.to_str()) {
        Some(value) => value.to_ascii_lowercase(),
        None => return false,
    };
    extension == PACKAGE_EXTENSION
}

pub fn inspect_path(
    path: &Path,
    sink: &dyn InspectSink,
) -> NovelResult<(PackageReader<File>, ValidatedPackage)> {
    begin(sink, InspectStep::Format);
    let checked = check_package_path(path).map(|()| Outcome::ok((), None));
    settle(sink, InspectStep::Format, checked)?;
    begin(sink, InspectStep::Open);
    let opened = open_file(path);
    let file = settle_open(sink, opened)?;
    inspect_reader(file, sink)
}

fn open_file(path: &Path) -> NovelResult<File> {
    File::open(path).map_err(|error| {
        NovelError::new(
            NovelErrorCode::PackageOpen,
            format!("cannot open {}: {error}", path.display()),
        )
    })
}

fn settle_open(sink: &dyn InspectSink, opened: NovelResult<File>) -> NovelResult<File> {
    match opened {
        Ok(file) => Ok(file),
        Err(error) => {
            report_failure(sink, InspectStep::Open, &error);
            Err(error)
        }
    }
}

pub fn inspect_reader<R: Read + Seek>(
    source: R,
    sink: &dyn InspectSink,
) -> NovelResult<(PackageReader<R>, ValidatedPackage)> {
    let mut archive = match open_archive(source) {
        Ok(archive) => archive,
        Err(error) => {
            report_failure(sink, InspectStep::Open, &error);
            return Err(error);
        }
    };
    let entries = archive_entries(&mut archive);
    settle(sink, InspectStep::Open, entries)?;

    begin(sink, InspectStep::Manifest);
    let parsed = read_book(&mut archive);
    let book = settle(sink, InspectStep::Manifest, parsed)?;

    begin(sink, InspectStep::Chapters);
    let present = check_chapter_files(&mut archive, &book);
    settle(sink, InspectStep::Chapters, present)?;

    begin(sink, InspectStep::List);
    let listed = read_chapter_list(&mut archive, &book);
    let chapters = settle(sink, InspectStep::List, listed)?;

    begin(sink, InspectStep::Cover);
    let found = find_cover(&mut archive, &book);
    let cover = settle(sink, InspectStep::Cover, found)?;

    let package = ValidatedPackage {
        title: book.title.trim().to_string(),
        name: book.name.trim().to_string(),
        author: book.author.trim().to_string(),
        lang: map_lang(&book.lang)?,
        description: book.description.trim().to_string(),
        tags: book_tags(&book.tags),
        chapters,
        cover,
    };
    Ok((PackageReader { archive }, package))
}

fn begin(sink: &dyn InspectSink, step: InspectStep) {
    sink.emit(InspectEvent::new(step, InspectStatus::Running, None));
}

fn report_failure(sink: &dyn InspectSink, step: InspectStep, error: &NovelError) {
    sink.emit(InspectEvent::new(
        step,
        InspectStatus::Fail,
        Some(error.detail.clone()),
    ));
}

fn settle<T>(
    sink: &dyn InspectSink,
    step: InspectStep,
    result: NovelResult<Outcome<T>>,
) -> NovelResult<T> {
    match result {
        Ok(outcome) => {
            sink.emit(InspectEvent::new(step, outcome.status, outcome.detail));
            Ok(outcome.value)
        }
        Err(error) => {
            report_failure(sink, step, &error);
            Err(error)
        }
    }
}

fn open_archive<R: Read + Seek>(source: R) -> NovelResult<ZipArchive<R>> {
    ZipArchive::new(source).map_err(|error| {
        NovelError::new(
            NovelErrorCode::PackageOpen,
            format!("not a readable zip archive: {error}"),
        )
    })
}

fn archive_entries<R: Read + Seek>(archive: &mut ZipArchive<R>) -> NovelResult<Outcome<()>> {
    let mut total: u64 = 0;
    for index in 0..archive.len() {
        let file = archive.by_index_raw(index).map_err(open_failure)?;
        let name = file.name().map_err(open_failure)?;
        if is_unsafe_name(&name) {
            return Err(NovelError::new(
                NovelErrorCode::PackageOpen,
                format!("unsafe entry name '{name}'"),
            ));
        }
        total = total.saturating_add(file.size());
    }
    check_total_size(total)?;
    Ok(Outcome::ok((), Some(format!("{} entries", archive.len()))))
}

fn check_total_size(total: u64) -> NovelResult<()> {
    if total > MAX_TOTAL_BYTES {
        return Err(NovelError::new(
            NovelErrorCode::PackageLimit,
            format!(
                "package expands to more than {} MiB",
                MAX_TOTAL_BYTES / (1024 * 1024)
            ),
        ));
    }
    Ok(())
}

fn open_failure(error: zip::result::ZipError) -> NovelError {
    NovelError::new(NovelErrorCode::PackageOpen, error.to_string())
}

fn is_unsafe_name(name: &str) -> bool {
    if name.is_empty() || name.starts_with('/') || name.starts_with('\\') {
        return true;
    }
    if name.as_bytes().get(1) == Some(&b':') {
        return true;
    }
    name.split(['/', '\\']).any(is_parent_component)
}

fn is_parent_component(part: &str) -> bool {
    part == ".."
}

fn read_entry<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    name: &str,
    limit: u64,
) -> NovelResult<Vec<u8>> {
    let file = match archive.by_name(name) {
        Ok(file) => file,
        Err(error) => {
            return Err(NovelError::new(
                NovelErrorCode::PackageChapters,
                format!("cannot read {name}: {error}"),
            ));
        }
    };
    if file.size() > limit {
        return Err(entry_too_large(name, limit));
    }
    let mut bytes = Vec::new();
    let read = file.take(limit + 1).read_to_end(&mut bytes);
    if let Err(error) = read {
        return Err(NovelError::new(
            NovelErrorCode::PackageChapters,
            format!("cannot read {name}: {error}"),
        ));
    }
    if bytes.len() as u64 > limit {
        return Err(entry_too_large(name, limit));
    }
    Ok(bytes)
}

fn entry_too_large(name: &str, limit: u64) -> NovelError {
    NovelError::new(
        NovelErrorCode::PackageLimit,
        format!("{name} is larger than {} MiB", limit / (1024 * 1024)),
    )
}

fn decode_chapter(file: &str, bytes: Vec<u8>) -> NovelResult<String> {
    let xhtml = String::from_utf8(bytes)
        .map_err(|_| chapters_error(format!("{file} is not valid UTF-8")))?;
    let text = epub::chapter_text(&xhtml)
        .map_err(|detail| chapters_error(format!("cannot read {file}: {detail}")))?;
    Ok(normalize_chapter_text(&text))
}

fn manifest_error(detail: impl Into<String>) -> NovelError {
    NovelError::new(NovelErrorCode::PackageManifest, detail)
}

fn read_book<R: Read + Seek>(archive: &mut ZipArchive<R>) -> NovelResult<Outcome<EpubBook>> {
    let mut read = |name: &str| read_entry(archive, name, MAX_ENTRY_BYTES).map_err(|e| e.detail);
    let mut book = epub::read_book(&mut read).map_err(manifest_error)?;
    if book.title.trim().is_empty() {
        return Err(manifest_error("the EPUB has no title"));
    }
    check_chapter_count(book.chapters.len())?;
    if map_lang(&book.lang).is_err() {
        book.lang = FALLBACK_LANG.to_string();
    }
    Ok(Outcome::ok(book, None))
}

fn check_chapter_count(count: usize) -> NovelResult<()> {
    if count == 0 {
        return Err(manifest_error("the EPUB lists no chapters"));
    }
    if count > MAX_CHAPTERS {
        return Err(NovelError::new(
            NovelErrorCode::PackageLimit,
            format!("package has {count} chapters, the limit is {MAX_CHAPTERS}"),
        ));
    }
    Ok(())
}

fn book_tags(raw: &[String]) -> Vec<String> {
    let mut tags = Vec::new();
    for item in raw {
        let tag = normalize_tag(item);
        if !tag.is_empty() && !tags.contains(&tag) && tags.len() < MAX_TAGS {
            tags.push(tag);
        }
    }
    tags
}

pub fn map_lang(raw: &str) -> NovelResult<String> {
    let lowered = raw.trim().to_lowercase();
    let primary = lowered.split(['-', '_']).next().unwrap_or_default();
    for (code, mapped) in PACKAGE_LANGS {
        if primary == code {
            return Ok(mapped.to_string());
        }
    }
    Err(manifest_error(format!("unsupported lang '{raw}'")))
}

fn check_chapter_files<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    book: &EpubBook,
) -> NovelResult<Outcome<()>> {
    for chapter in &book.chapters {
        check_chapter_file(archive, &chapter.file)?;
    }
    let count = book.chapters.len();
    Ok(Outcome::ok((), Some(format!("{count} files"))))
}

fn chapters_error(detail: impl Into<String>) -> NovelError {
    NovelError::new(NovelErrorCode::PackageChapters, detail)
}

fn check_chapter_file<R: Read + Seek>(archive: &mut ZipArchive<R>, file: &str) -> NovelResult<()> {
    if is_unsafe_name(file) {
        return Err(chapters_error(format!(
            "chapter file '{file}' has an unsafe name"
        )));
    }
    let size = match archive.by_name(file) {
        Ok(entry) => entry.size(),
        Err(_) => return Err(chapters_error(format!("chapter file '{file}' is missing"))),
    };
    if size > MAX_ENTRY_BYTES {
        return Err(entry_too_large(file, MAX_ENTRY_BYTES));
    }
    Ok(())
}

fn read_chapter_list<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    book: &EpubBook,
) -> NovelResult<Outcome<Vec<PackageChapter>>> {
    let mut chapters = Vec::with_capacity(book.chapters.len());
    let mut words: i64 = 0;
    for (index, entry) in book.chapters.iter().enumerate() {
        let chapter = read_chapter_info(archive, entry, index + 1)?;
        if chapter.word_count == 0 {
            continue;
        }
        words += chapter.word_count;
        chapters.push(chapter);
    }
    if chapters.is_empty() {
        return Err(chapters_error("no chapter has any text"));
    }
    let count = chapters.len();
    Ok(Outcome::ok(
        chapters,
        Some(format!("{count} chapters, {words} words")),
    ))
}

fn read_chapter_info<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    entry: &EpubChapter,
    number: usize,
) -> NovelResult<PackageChapter> {
    let title = entry.title.trim();
    if title.is_empty() {
        return Err(chapters_error(format!(
            "chapter {number} has an empty title"
        )));
    }
    let bytes = read_entry(archive, &entry.file, MAX_ENTRY_BYTES)?;
    let text = decode_chapter(&entry.file, bytes)?;
    Ok(PackageChapter {
        file: entry.file.clone(),
        title: title.to_string(),
        word_count: word_count(&text),
    })
}

fn find_cover<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    book: &EpubBook,
) -> NovelResult<Outcome<Option<PackageCover>>> {
    let Some(name) = book.cover.as_deref().map(str::trim) else {
        return Ok(Outcome::warn(None, "the EPUB names no cover".to_string()));
    };
    Ok(match inspect_cover(archive, name) {
        Ok(cover) => Outcome::ok(Some(cover), Some(name.to_string())),
        Err(reason) => Outcome::warn(None, reason),
    })
}

fn inspect_cover<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    name: &str,
) -> Result<PackageCover, String> {
    if is_unsafe_name(name) {
        return Err(format!("cover '{name}' has an unsafe name"));
    }
    let Some(kind) = CoverKind::from_extension(name) else {
        return Err(format!("cover '{name}' is not a JPEG or PNG image"));
    };
    let bytes = match read_entry(archive, name, COVER_MAX_BYTES as u64) {
        Ok(bytes) => bytes,
        Err(error) if error.code == NovelErrorCode::PackageLimit => return Err(error.detail),
        Err(_) => return Err(format!("cover '{name}' was not found")),
    };
    if !kind.matches(&bytes) {
        return Err(format!("cover '{name}' content is not a {}", kind.mime()));
    }
    Ok(PackageCover {
        entry: name.to_string(),
        kind,
    })
}

pub fn package_destination(path: &Path) -> PathBuf {
    if has_package_extension(path) {
        return path.to_path_buf();
    }
    let mut name = OsString::from(path.as_os_str());
    name.push(format!(".{PACKAGE_EXTENSION}"));
    PathBuf::from(name)
}

pub struct ExportSource<'a> {
    pub novel: &'a NovelRow,
    pub tags: &'a [String],
    pub chapters: &'a [ChapterRow],
}

pub fn write_package(files: &NovelFiles, source: &ExportSource, dest: &Path) -> NovelResult<()> {
    let part = part_path(dest);
    let written = write_entries(files, source, &part);
    if written.is_err() {
        let _ = fs::remove_file(&part);
        return written;
    }
    let renamed = fs::rename(&part, dest).map_err(NovelError::from);
    if renamed.is_err() {
        let _ = fs::remove_file(&part);
    }
    renamed
}

fn part_path(dest: &Path) -> PathBuf {
    let mut name = OsString::from(dest.as_os_str());
    name.push(PART_SUFFIX);
    PathBuf::from(name)
}

fn write_entries(files: &NovelFiles, source: &ExportSource, path: &Path) -> NovelResult<()> {
    let ExportSource {
        novel, chapters, ..
    } = *source;
    let cover = files.read_cover(novel.id)?;
    let names = chapter_names(chapters.len());
    let listed = listed_chapters(chapters, &names);
    let lang = novel.lang.to_lowercase();
    let identifier = format!("urn:uuid:{}", Uuid::new_v4());
    let modified = chrono::Utc::now().format(MODIFIED_FORMAT).to_string();
    let cover_href = cover.as_ref().map(|(kind, _)| cover_entry(*kind));
    let cover_mime = cover.as_ref().map(|(kind, _)| kind.mime());
    let book = BookExport {
        identifier: &identifier,
        modified: &modified,
        title: &novel.title,
        name: &novel.name,
        author: &novel.author,
        lang: &lang,
        description: &novel.description,
        tags: source.tags,
        cover: cover_href
            .as_deref()
            .zip(cover_mime)
            .map(|(href, mime)| BookCover { href, mime }),
        chapters: &listed,
    };
    let mut writer = ZipWriter::new(File::create(path)?);
    write_book(&mut writer, &book)?;
    if let (Some((_, bytes)), Some(href)) = (&cover, &cover_href) {
        add_entry(&mut writer, deflated(), href, bytes)?;
    }
    for (chapter, entry) in chapters.iter().zip(&listed) {
        let paragraphs = files.read_chapter(novel.id, &chapter.id)?;
        let texts: Vec<&str> = paragraphs.iter().map(|p| p.text.as_str()).collect();
        let document = epub::chapter_document(&lang, &entry.title, &texts);
        add_entry(&mut writer, deflated(), &entry.file, document.as_bytes())?;
    }
    let linked = link_chapters(
        chapters.iter().map(|chapter| chapter.id.as_str()),
        names.iter().map(String::as_str),
    );
    for attachment in attachments(files.root(), novel.id, &linked)? {
        if let Some(bytes) = attachment.read_local()? {
            add_entry(&mut writer, deflated(), &attachment.entry, &bytes)?;
        }
    }
    writer.finish().map_err(zip_failure)?;
    Ok(())
}

fn write_book(writer: &mut ZipWriter<File>, book: &BookExport) -> NovelResult<()> {
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let mimetype = epub::MIMETYPE.as_bytes();
    add_entry(writer, stored, epub::MIMETYPE_ENTRY, mimetype)?;
    let container = epub::container_document();
    add_entry(
        writer,
        deflated(),
        epub::CONTAINER_ENTRY,
        container.as_bytes(),
    )?;
    let package = epub::package_document(book);
    add_entry(writer, deflated(), epub::PACKAGE_ENTRY, package.as_bytes())?;
    let nav = epub::nav_document(book);
    add_entry(writer, deflated(), epub::NAV_ENTRY, nav.as_bytes())
}

fn deflated() -> SimpleFileOptions {
    SimpleFileOptions::default().compression_method(CompressionMethod::Deflated)
}

pub fn link_chapters<'a>(
    ids: impl Iterator<Item = &'a str>,
    files: impl Iterator<Item = &'a str>,
) -> Vec<LinkedChapter<'a>> {
    ids.zip(files)
        .map(|(id, file)| LinkedChapter { id, file })
        .collect()
}

fn listed_chapters(chapters: &[ChapterRow], names: &[String]) -> Vec<EpubChapter> {
    chapters
        .iter()
        .zip(names)
        .map(|(chapter, name)| EpubChapter {
            file: name.clone(),
            title: chapter.title.clone(),
        })
        .collect()
}

fn chapter_names(count: usize) -> Vec<String> {
    let width = count.to_string().len().max(MIN_NUMBER_WIDTH);
    (1..=count)
        .map(|number| format!("{CHAPTERS_PREFIX}{number:0width$}.xhtml"))
        .collect()
}

fn cover_entry(kind: CoverKind) -> String {
    format!("cover.{}", kind.extension())
}

fn add_entry(
    writer: &mut ZipWriter<File>,
    options: SimpleFileOptions,
    name: &str,
    bytes: &[u8],
) -> NovelResult<()> {
    writer.start_file(name, options).map_err(zip_failure)?;
    writer.write_all(bytes)?;
    Ok(())
}

fn zip_failure(error: zip::result::ZipError) -> NovelError {
    NovelError::new(NovelErrorCode::Io, format!("cannot write package: {error}"))
}
