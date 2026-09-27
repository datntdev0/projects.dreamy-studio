use crate::features::novel::files::write_atomic;
use crate::features::novel::knowledge::files::KnowledgeFiles;
use crate::features::novel::knowledge::models::KnowledgeLang;
use crate::features::novel::models::NovelError;
use crate::features::novel::models::NovelErrorCode;
use crate::features::novel::models::NovelResult;
use crate::features::novel::package::CHAPTERS_PREFIX;
use crate::features::novel::translation::dictionary::DictionaryFiles;
use crate::features::novel::translation::files::TranslationFiles;
use crate::features::novel::translation::models::TranslationTarget;
use crate::shared::files::read_if_exists;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

const TRANSLATION_PREFIX: &str = "translation/";
const KNOWLEDGE_PREFIX: &str = "knowledge/";

const GUIDELINES_ENTRY: &str = "guidelines.json";
const DICTIONARY_ENTRY: &str = "dictionary.jsonl";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AttachmentFormat {
    Json,
    JsonLines,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Attachment {
    pub entry: String,
    pub local: PathBuf,
    format: AttachmentFormat,
}

impl Attachment {
    fn json(entry: String, local: PathBuf) -> Self {
        Self {
            entry,
            local,
            format: AttachmentFormat::Json,
        }
    }

    fn json_lines(entry: String, local: PathBuf) -> Self {
        Self {
            entry,
            local,
            format: AttachmentFormat::JsonLines,
        }
    }

    pub fn read_local(&self) -> NovelResult<Option<Vec<u8>>> {
        Ok(read_if_exists(&self.local)?)
    }

    pub fn restore(&self, bytes: &[u8]) -> NovelResult<()> {
        self.validate(bytes)?;
        if let Some(dir) = self.local.parent() {
            fs::create_dir_all(dir)?;
        }
        write_atomic(&self.local, bytes)?;
        Ok(())
    }

    fn validate(&self, bytes: &[u8]) -> NovelResult<()> {
        let valid = match self.format {
            AttachmentFormat::Json => is_json(bytes),
            AttachmentFormat::JsonLines => bytes
                .split(|byte| *byte == b'\n')
                .filter(|line| !line.trim_ascii().is_empty())
                .all(is_json),
        };
        if valid {
            return Ok(());
        }
        Err(NovelError::new(
            NovelErrorCode::PackageFormat,
            format!("{} is not valid JSON", self.entry),
        ))
    }
}

pub struct LinkedChapter<'a> {
    pub id: &'a str,
    pub file: &'a str,
}

pub fn attachments(
    root: &Path,
    novel_id: i64,
    chapters: &[LinkedChapter],
) -> NovelResult<Vec<Attachment>> {
    let mut list = translation_attachments(root, novel_id, chapters)?;
    list.extend(knowledge_attachments(root, novel_id, chapters)?);
    Ok(list)
}

fn translation_attachments(
    root: &Path,
    novel_id: i64,
    chapters: &[LinkedChapter],
) -> NovelResult<Vec<Attachment>> {
    let translation = TranslationFiles::new(root.to_path_buf());
    let dictionary = DictionaryFiles::new(root.to_path_buf());
    let mut list = vec![Attachment::json(
        format!("{TRANSLATION_PREFIX}{GUIDELINES_ENTRY}"),
        translation.guidelines_path(novel_id),
    )];
    for target in TranslationTarget::ALL {
        let dir = target.dir_name();
        list.push(Attachment::json_lines(
            format!("{TRANSLATION_PREFIX}{dir}/{DICTIONARY_ENTRY}"),
            dictionary.path(novel_id, target),
        ));
        for chapter in chapters {
            let local = translation
                .chapter_path(novel_id, target, chapter.id)
                .map_err(|error| NovelError::invalid(error.detail))?;
            list.push(Attachment::json(
                chapter_entry(TRANSLATION_PREFIX, dir, chapter.file),
                local,
            ));
        }
    }
    Ok(list)
}

fn knowledge_attachments(
    root: &Path,
    novel_id: i64,
    chapters: &[LinkedChapter],
) -> NovelResult<Vec<Attachment>> {
    let knowledge = KnowledgeFiles::new(root.to_path_buf());
    let mut list = Vec::new();
    for lang in KnowledgeLang::ALL {
        for chapter in chapters {
            let local = knowledge
                .chapter_path(novel_id, lang, chapter.id)
                .map_err(|error| NovelError::invalid(error.detail))?;
            list.push(Attachment::json(
                chapter_entry(KNOWLEDGE_PREFIX, lang.dir_name(), chapter.file),
                local,
            ));
        }
    }
    Ok(list)
}

fn chapter_entry(prefix: &str, dir: &str, chapter_file: &str) -> String {
    format!("{prefix}{dir}/{}.json", chapter_stem(chapter_file))
}

fn chapter_stem(chapter_file: &str) -> &str {
    let name = chapter_file
        .strip_prefix(CHAPTERS_PREFIX)
        .unwrap_or(chapter_file);
    name.rsplit_once('.').map_or(name, |(stem, _)| stem)
}

fn is_json(bytes: &[u8]) -> bool {
    serde_json::from_slice::<serde_json::Value>(bytes).is_ok()
}
