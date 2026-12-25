use crate::features::novel::files::NovelFiles;
use crate::features::novel::models::ChapterMatch;
use crate::features::novel::models::ChapterRow;
use crate::features::novel::models::NovelErrorCode;
use crate::features::novel::models::Paragraph;
use crate::features::novel::repository::NovelRepository;
use crate::features::novel::repository::NovelRow;
use crate::features::novel::service::collect_matches;
use crate::features::novel::service::match_texts;
use crate::features::novel::service::normalize_paragraph;
use crate::features::novel::service::split_paragraphs;
use crate::features::novel::translation::dictionary::DictionaryFiles;
use crate::features::novel::translation::dictionary::contains_term;
use crate::features::novel::translation::discovery::occurrences::count_occurrences;
use crate::features::novel::translation::discovery::scan::Candidate;
use crate::features::novel::translation::discovery::scan::find_candidates;
use crate::features::novel::translation::discovery::units::SourceText;
use crate::features::novel::translation::files::TranslationFiles;
use crate::features::novel::translation::models::ChapterFile;
use crate::features::novel::translation::models::DictChanges;
use crate::features::novel::translation::models::DictEntry;
use crate::features::novel::translation::models::DictInput;
use crate::features::novel::translation::models::DictPatch;
use crate::features::novel::translation::models::DictTerm;
use crate::features::novel::translation::models::DismissedEntry;
use crate::features::novel::translation::models::TermPassage;
use crate::features::novel::translation::models::TranslatedParagraph;
use crate::features::novel::translation::models::TranslationError;
use crate::features::novel::translation::models::TranslationErrorCode;
use crate::features::novel::translation::models::TranslationResult;
use crate::features::novel::translation::models::TranslationTarget;
use crate::features::novel::translation::warnings::TranslationWarning;
use crate::features::novel::translation::warnings::WarningKind;
use crate::features::novel::translation::warnings::chapter_warnings;
use crate::features::novel::translation::warnings::entry_check;
use crate::features::workspace::inspector::WORKSPACE_DB_FILE;
use crate::features::workspace::repository::format_timestamp;
use crate::features::workspace::session::WorkspaceSession;
use crate::infra::storage::database::Database;
use chrono::Utc;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::MutexGuard;

const MAX_TERM_PASSAGES: usize = 3;

pub const DICT_TYPES: [&str; 5] = ["name", "place", "org", "title", "term"];

#[derive(Debug, Clone, Default)]
pub struct TranslationService {
    gate: Arc<Mutex<()>>,
}

impl TranslationService {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn open(&self, session: &WorkspaceSession) -> TranslationResult<TranslationWorkspace> {
        match session.current() {
            Some(current) => Ok(TranslationWorkspace::with_gate(
                PathBuf::from(current.path),
                self.gate.clone(),
            )),
            None => Err(TranslationError::new(
                TranslationErrorCode::NoWorkspace,
                "no workspace is open",
            )),
        }
    }
}

#[derive(Debug, Clone)]
pub struct TranslationWorkspace {
    dir: PathBuf,
    gate: Arc<Mutex<()>>,
}

impl TranslationWorkspace {
    pub fn with_gate(dir: PathBuf, gate: Arc<Mutex<()>>) -> Self {
        Self { dir, gate }
    }

    pub fn dir(&self) -> &std::path::Path {
        &self.dir
    }

    pub fn get(&self, novel_id: i64, target: &str) -> TranslationResult<NovelTranslation> {
        let target = self.target_for(novel_id, target)?;
        let db = self.database()?;
        let repo = NovelRepository::new(db.connection());
        let chapters = repo.list_chapters(novel_id)?;
        let dict = self.dictionary().list(novel_id, target)?;
        let files = self.files();
        let mut translated = BTreeMap::new();
        let mut warnings = Vec::new();
        for chapter in chapters {
            if let Some(file) = files
                .read_chapter(novel_id, target, &chapter.id)?
                .filter(|file| !file.paragraphs.is_empty())
            {
                let original = self.read_original(novel_id, &chapter.id)?;
                warnings.extend(chapter_warnings(&chapter.id, &original, &file, &dict));
                translated.insert(chapter.id, chapter_translation(&file));
            }
        }
        Ok(NovelTranslation {
            guidelines: files.read_guidelines(novel_id, target)?,
            dict,
            chapters: translated,
            warnings,
        })
    }

    pub fn translated_chapters(
        &self,
        novel_id: i64,
        target: &str,
    ) -> TranslationResult<Vec<String>> {
        self.files().list_chapters(novel_id, parse_target(target)?)
    }

    pub fn warnings(
        &self,
        novel_id: i64,
        target: &str,
    ) -> TranslationResult<Vec<TranslationWarning>> {
        Ok(self.get(novel_id, target)?.warnings)
    }

    pub fn guidelines_save(
        &self,
        novel_id: i64,
        target: &str,
        text: &str,
    ) -> TranslationResult<bool> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target)?;
        let files = self.files();
        let text = text.trim();
        if files.read_guidelines(novel_id, target)? == text {
            return Ok(false);
        }
        files.write_guidelines(novel_id, target, text)?;
        Ok(true)
    }

    pub fn dict_add(
        &self,
        novel_id: i64,
        target: &str,
        input: DictInput,
    ) -> TranslationResult<DictChange> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target)?;
        let input = clean_input(input)?;
        let entry = self.dictionary().insert(novel_id, target, &input, &now())?;
        let flagged = self.flagged(novel_id, target, &entry)?;
        Ok(DictChange { entry, flagged })
    }

    pub fn dict_update(
        &self,
        novel_id: i64,
        id: i64,
        patch: DictPatch,
    ) -> TranslationResult<DictChange> {
        let _gate = lock(&self.gate);
        let db = self.database()?;
        require_novel(&NovelRepository::new(db.connection()), novel_id)?;
        let dictionary = self.dictionary();
        let (target, old) = dictionary
            .find(novel_id, id)?
            .ok_or_else(|| missing_entry(id))?;
        let entry = apply_patch(old, patch)?;
        dictionary.update(novel_id, &entry, &now())?;
        let flagged = self.flagged(novel_id, target, &entry)?;
        Ok(DictChange { entry, flagged })
    }

    pub fn dict_delete(&self, novel_id: i64, id: i64) -> TranslationResult<()> {
        let _gate = lock(&self.gate);
        let db = self.database()?;
        require_novel(&NovelRepository::new(db.connection()), novel_id)?;
        if !self.dictionary().delete(novel_id, id)? {
            return Err(missing_entry(id));
        }
        Ok(())
    }

    pub fn dict_clear(&self, novel_id: i64) -> TranslationResult<()> {
        let _gate = lock(&self.gate);
        let db = self.database()?;
        require_novel(&NovelRepository::new(db.connection()), novel_id)?;
        self.dictionary().clear(novel_id)
    }

    pub fn dict_exclude(
        &self,
        novel_id: i64,
        target: &str,
        input: DictInput,
    ) -> TranslationResult<()> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target)?;
        let input = clean_input(input)?;
        self.dictionary().exclude(novel_id, target, &input, &now())
    }

    pub fn dict_restore(&self, novel_id: i64, src: &str) -> TranslationResult<()> {
        let _gate = lock(&self.gate);
        if !self.dictionary().restore(novel_id, src, &now())? {
            return Err(TranslationError::not_found(format!(
                "dictionary entry '{src}' does not exist"
            )));
        }
        Ok(())
    }

    pub fn dict_terms(&self, novel_id: i64) -> TranslationResult<Vec<DictTerm>> {
        let db = self.database()?;
        require_novel(&NovelRepository::new(db.connection()), novel_id)?;
        self.dictionary().terms(novel_id)
    }

    pub fn dict_passages(
        &self,
        novel_id: i64,
        target: &str,
        src: &str,
    ) -> TranslationResult<Vec<TermPassage>> {
        let target = self.target_for(novel_id, target)?;
        let files = self.files();
        let translated: HashSet<String> =
            files.list_chapters(novel_id, target)?.into_iter().collect();
        let db = self.database()?;
        let mut chapters = NovelRepository::new(db.connection()).list_chapters(novel_id)?;
        chapters.sort_by_key(|chapter| chapter.seq);
        let mut paired = Vec::new();
        let mut plain = Vec::new();
        for chapter in chapters {
            let originals = self
                .original_if_present(novel_id, &chapter.id)?
                .unwrap_or_default();
            let passages = term_passages(&chapter, &originals, src);
            if passages.is_empty() {
                continue;
            }
            if translated.contains(&chapter.id) {
                paired.push(passages);
            } else {
                plain.push(passages);
            }
        }
        let mut chosen = spread(paired, MAX_TERM_PASSAGES);
        chosen.extend(spread(plain, MAX_TERM_PASSAGES - chosen.len()));
        chosen.sort_by_key(|passages| passages[0].seq);
        for passages in &mut chosen {
            let chapter_id = &passages[0].chapter_id;
            if translated.contains(chapter_id) {
                let file = files.read_chapter(novel_id, target, chapter_id)?;
                for passage in passages {
                    passage.translation = prior_paragraph(file.as_ref(), passage.n - 1).text;
                }
            }
        }
        if chosen.len() < MAX_TERM_PASSAGES {
            let passages = chosen.into_iter().flatten().collect();
            return Ok(spread(passages, MAX_TERM_PASSAGES));
        }
        Ok(chosen.into_iter().filter_map(best_passage).collect())
    }

    pub fn dictionary_apply(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        changes: DictChanges,
    ) -> TranslationResult<()> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target.as_str())?;
        let entries = changes
            .entries
            .into_iter()
            .map(clean_input)
            .collect::<TranslationResult<Vec<_>>>()?;
        let changes = DictChanges { entries, ..changes };
        self.dictionary().apply(novel_id, target, &changes, &now())
    }

    pub fn dictionary_of(
        &self,
        novel_id: i64,
        target: TranslationTarget,
    ) -> TranslationResult<NovelDictionary> {
        let target = self.target_for(novel_id, target.as_str())?;
        let terms = self.dictionary().terms(novel_id)?;
        Ok(NovelDictionary {
            guidelines: self.files().read_guidelines(novel_id, target)?,
            entries: terms
                .iter()
                .filter(|term| !term.excluded)
                .map(|term| target_entry(term, target))
                .collect(),
            excluded: terms
                .into_iter()
                .filter(|term| term.excluded)
                .map(|term| term.src)
                .collect(),
        })
    }

    pub fn dict_counts(&self, novel_id: i64) -> TranslationResult<BTreeMap<String, usize>> {
        let terms = self.dict_terms(novel_id)?;
        let srcs: Vec<String> = terms.into_iter().map(|term| term.src).collect();
        let counts = self.occurrences(novel_id, &srcs)?;
        Ok(srcs.into_iter().zip(counts).collect())
    }

    pub fn occurrences(&self, novel_id: i64, terms: &[String]) -> TranslationResult<Vec<usize>> {
        if terms.is_empty() {
            return Ok(Vec::new());
        }
        let originals = self.originals(novel_id)?;
        let texts = originals
            .iter()
            .flat_map(|(_, paragraphs)| paragraphs)
            .map(|paragraph| paragraph.text.as_str());
        Ok(count_occurrences(texts, terms))
    }

    pub fn scan_terms(&self, novel_id: i64, limit: usize) -> TranslationResult<Vec<Candidate>> {
        let known: HashSet<String> = self
            .dict_terms(novel_id)?
            .iter()
            .map(|term| term.src.to_lowercase())
            .collect();
        let mut source = SourceText::default();
        for (seq, paragraphs) in self.originals(novel_id)? {
            for paragraph in paragraphs {
                source.push(seq, &paragraph.text);
            }
        }
        Ok(find_candidates(&source, &known, limit))
    }

    pub fn clear(&self, novel_id: i64) -> TranslationResult<()> {
        let _gate = lock(&self.gate);
        let db = self.database()?;
        require_novel(&NovelRepository::new(db.connection()), novel_id)?;
        self.files().clear_novel(novel_id)
    }

    pub fn passage_save(
        &self,
        novel_id: i64,
        target: &str,
        chapter_id: &str,
        n: usize,
        text: &str,
    ) -> TranslationResult<ChapterTranslation> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target)?;
        let text = passage_text(text)?;
        self.resync_passage(novel_id, target, chapter_id, n, Some(text))
    }

    pub fn passage_dismiss(
        &self,
        novel_id: i64,
        target: &str,
        chapter_id: &str,
        n: usize,
    ) -> TranslationResult<ChapterTranslation> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target)?;
        self.resync_passage(novel_id, target, chapter_id, n, None)
    }

    fn resync_passage(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        chapter_id: &str,
        n: usize,
        text: Option<String>,
    ) -> TranslationResult<ChapterTranslation> {
        let mut chapter = self.translation_chapter(novel_id, target, chapter_id)?;
        let originals = self.read_original(novel_id, chapter_id)?;
        let original = nth(&originals, n)?;
        let paragraph = nth_mut(&mut chapter.paragraphs, n)?;
        if let Some(text) = text {
            paragraph.text = text;
        }
        paragraph.original_hashcheck = original.hashcheck.clone();
        self.store_chapter(novel_id, target, chapter_id, &chapter)
    }

    pub fn entry_dismiss(
        &self,
        novel_id: i64,
        target: &str,
        chapter_id: &str,
        n: usize,
        entry_id: i64,
    ) -> TranslationResult<ChapterTranslation> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target)?;
        let entry = self
            .dictionary()
            .list(novel_id, target)?
            .into_iter()
            .find(|entry| entry.id == entry_id)
            .ok_or_else(|| missing_entry(entry_id))?;
        let mut chapter = self.translation_chapter(novel_id, target, chapter_id)?;
        let paragraph = nth_mut(&mut chapter.paragraphs, n)?;
        let check = entry_check(&entry, paragraph);
        paragraph.dismissed.retain(|item| item.entry_id != entry_id);
        paragraph.dismissed.push(DismissedEntry { entry_id, check });
        self.store_chapter(novel_id, target, chapter_id, &chapter)
    }

    pub fn chapter_write(
        &self,
        novel_id: i64,
        target: &str,
        chapter_id: &str,
        input: ChapterWrite,
    ) -> TranslationResult<Option<ChapterTranslation>> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target)?;
        self.require_chapter(novel_id, chapter_id)?;
        let files = self.files();
        let old = files.read_chapter(novel_id, target, chapter_id)?;
        let title = match input.title {
            Some(title) => title.trim().to_string(),
            None => old
                .as_ref()
                .map(|chapter| chapter.title.clone())
                .unwrap_or_default(),
        };
        let mut paragraphs = match input.paragraphs {
            Some(texts) => {
                let originals = self.read_original(novel_id, chapter_id)?;
                written_paragraphs(&texts, &originals, old.as_ref())
            }
            None => old
                .as_ref()
                .map(|chapter| chapter.paragraphs.clone())
                .unwrap_or_default(),
        };
        for passage in &input.passages {
            nth_mut(&mut paragraphs, passage.n)?.text = passage_text(&passage.text)?;
        }
        if paragraphs.is_empty() {
            files.remove_chapter(novel_id, target, chapter_id)?;
            return Ok(None);
        }
        let chapter = ChapterFile { title, paragraphs };
        files.write_chapter(novel_id, target, chapter_id, &chapter)?;
        Ok(Some(chapter_translation(&chapter)))
    }

    pub fn note_save(
        &self,
        novel_id: i64,
        target: &str,
        chapter_id: &str,
        n: usize,
        text: &str,
    ) -> TranslationResult<ChapterTranslation> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target)?;
        let mut chapter = self.translation_chapter(novel_id, target, chapter_id)?;
        let paragraph = nth_mut(&mut chapter.paragraphs, n)?;
        paragraph.note = text.trim().to_string();
        self.store_chapter(novel_id, target, chapter_id, &chapter)
    }

    fn store_chapter(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        chapter_id: &str,
        chapter: &ChapterFile,
    ) -> TranslationResult<ChapterTranslation> {
        self.files()
            .write_chapter(novel_id, target, chapter_id, chapter)?;
        Ok(chapter_translation(chapter))
    }

    pub fn save_run(
        &self,
        novel_id: i64,
        target: &str,
        chapter_id: &str,
        passage: Option<usize>,
        mut run: TranslatedRun,
    ) -> TranslationResult<()> {
        let _gate = lock(&self.gate);
        let target = self.target_for(novel_id, target)?;
        self.require_chapter(novel_id, chapter_id)?;
        let originals = self.read_original(novel_id, chapter_id)?;
        let files = self.files();
        match passage {
            Some(n) => {
                if run.paragraphs.len() != 1 {
                    return Err(TranslationError::invalid(
                        "a passage run must have one paragraph",
                    ));
                }
                let mut chapter = files
                    .read_chapter(novel_id, target, chapter_id)?
                    .ok_or_else(|| {
                        TranslationError::not_found(format!(
                            "translation for chapter {chapter_id} does not exist"
                        ))
                    })?;
                let original = nth(&originals, n)?;
                let paragraph = nth_mut(&mut chapter.paragraphs, n)?;
                paragraph.text = run.paragraphs.remove(0);
                paragraph.original_hashcheck = original.hashcheck.clone();
                paragraph.dismissed.clear();
                files.write_chapter(novel_id, target, chapter_id, &chapter)?;
            }
            None => {
                if run.paragraphs.len() > originals.len() {
                    return Err(TranslationError::invalid(
                        "the run has more paragraphs than the original chapter",
                    ));
                }
                let old = files.read_chapter(novel_id, target, chapter_id)?;
                let paragraphs = run
                    .paragraphs
                    .into_iter()
                    .enumerate()
                    .map(|(index, text)| TranslatedParagraph {
                        original_hashcheck: originals[index].hashcheck.clone(),
                        text,
                        note: prior_paragraph(old.as_ref(), index).note,
                        dismissed: Vec::new(),
                    })
                    .collect();
                files.write_chapter(
                    novel_id,
                    target,
                    chapter_id,
                    &ChapterFile {
                        title: run.title,
                        paragraphs,
                    },
                )?;
            }
        }
        Ok(())
    }

    fn flagged(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        entry: &DictEntry,
    ) -> TranslationResult<usize> {
        Ok(self
            .warnings_for_target(novel_id, target)?
            .into_iter()
            .filter(|warning| {
                matches!(warning.kind, WarningKind::Dict) && warning.entry_id == Some(entry.id)
            })
            .count())
    }

    fn warnings_for_target(
        &self,
        novel_id: i64,
        target: TranslationTarget,
    ) -> TranslationResult<Vec<TranslationWarning>> {
        self.warnings(novel_id, target.as_str())
    }

    pub fn target_for(&self, novel_id: i64, raw: &str) -> TranslationResult<TranslationTarget> {
        let target = parse_target(raw)?;
        let db = self.database()?;
        let novel = require_novel(&NovelRepository::new(db.connection()), novel_id)?;
        if novel.lang.eq_ignore_ascii_case(target.as_str()) {
            return Err(TranslationError::invalid(
                "target must differ from the novel language",
            ));
        }
        Ok(target)
    }

    fn translation_chapter(
        &self,
        novel_id: i64,
        target: TranslationTarget,
        chapter_id: &str,
    ) -> TranslationResult<ChapterFile> {
        self.require_chapter(novel_id, chapter_id)?;
        self.files()
            .read_chapter(novel_id, target, chapter_id)?
            .ok_or_else(|| {
                TranslationError::not_found(format!(
                    "translation for chapter {chapter_id} does not exist"
                ))
            })
    }

    fn require_chapter(&self, novel_id: i64, chapter_id: &str) -> TranslationResult<()> {
        let db = self.database()?;
        if NovelRepository::new(db.connection())
            .find_chapter(novel_id, chapter_id)?
            .is_none()
        {
            return Err(TranslationError::not_found(format!(
                "chapter {chapter_id} does not exist in novel {novel_id}"
            )));
        }
        Ok(())
    }

    fn database(&self) -> TranslationResult<Database> {
        Ok(Database::open_read_write(
            &self.dir.join(WORKSPACE_DB_FILE),
        )?)
    }

    fn files(&self) -> TranslationFiles {
        TranslationFiles::new(self.dir.clone())
    }

    fn dictionary(&self) -> DictionaryFiles {
        DictionaryFiles::new(self.dir.clone())
    }

    fn originals(&self, novel_id: i64) -> TranslationResult<Vec<(i64, Vec<Paragraph>)>> {
        let db = self.database()?;
        let mut originals = Vec::new();
        for chapter in NovelRepository::new(db.connection()).list_chapters(novel_id)? {
            if let Some(paragraphs) = self.original_if_present(novel_id, &chapter.id)? {
                originals.push((chapter.seq, paragraphs));
            }
        }
        Ok(originals)
    }

    fn original_if_present(
        &self,
        novel_id: i64,
        chapter_id: &str,
    ) -> TranslationResult<Option<Vec<Paragraph>>> {
        match NovelFiles::new(self.dir.clone()).read_chapter(novel_id, chapter_id) {
            Ok(paragraphs) => Ok(Some(paragraphs)),
            Err(error) if error.code == NovelErrorCode::ChapterFileMissing => Ok(None),
            Err(error) => Err(TranslationError::new(
                TranslationErrorCode::Io,
                error.detail,
            )),
        }
    }

    fn read_original(&self, novel_id: i64, chapter_id: &str) -> TranslationResult<Vec<Paragraph>> {
        NovelFiles::new(self.dir.clone())
            .read_chapter(novel_id, chapter_id)
            .map_err(|error| TranslationError::new(TranslationErrorCode::Io, error.detail))
    }
}

#[derive(Debug, Clone)]
pub struct NovelDictionary {
    pub guidelines: String,
    pub entries: Vec<DictEntry>,
    pub excluded: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NovelTranslation {
    pub guidelines: String,
    pub dict: Vec<DictEntry>,
    pub chapters: BTreeMap<String, ChapterTranslation>,
    pub warnings: Vec<TranslationWarning>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterTranslation {
    pub title: String,
    pub paragraphs: Vec<PassageTranslation>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PassageTranslation {
    pub n: usize,
    pub original_hashcheck: String,
    pub text: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DictChange {
    pub entry: DictEntry,
    pub flagged: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterWrite {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub paragraphs: Option<Vec<String>>,
    #[serde(default)]
    pub passages: Vec<PassageEdit>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PassageEdit {
    pub n: usize,
    pub text: String,
}

#[derive(Debug, Clone)]
pub struct TranslatedRun {
    pub title: String,
    pub paragraphs: Vec<String>,
}

fn lock(mutex: &Mutex<()>) -> MutexGuard<'_, ()> {
    match mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

fn now() -> String {
    format_timestamp(Utc::now())
}

fn parse_target(raw: &str) -> TranslationResult<TranslationTarget> {
    TranslationTarget::parse(raw)
        .ok_or_else(|| TranslationError::invalid(format!("unsupported target '{raw}'")))
}

fn require_novel(repo: &NovelRepository, id: i64) -> TranslationResult<NovelRow> {
    repo.find_novel(id)?
        .ok_or_else(|| TranslationError::not_found(format!("novel {id} does not exist")))
}

fn clean_input(input: DictInput) -> TranslationResult<DictInput> {
    let input = input.trimmed();
    validate_input(&input)?;
    Ok(input)
}

fn validate_input(input: &DictInput) -> TranslationResult<()> {
    if input.src.is_empty() {
        return Err(TranslationError::invalid(
            "dictionary source must not be empty",
        ));
    }
    if !DICT_TYPES.contains(&input.kind.as_str()) {
        return Err(TranslationError::invalid("dictionary type is invalid"));
    }
    Ok(())
}

fn apply_patch(mut entry: DictEntry, patch: DictPatch) -> TranslationResult<DictEntry> {
    if let Some(src) = patch.src {
        entry.src = src.trim().to_string();
    }
    if let Some(dst) = patch.dst {
        entry.dst = dst.trim().to_string();
    }
    if let Some(kind) = patch.kind {
        entry.kind = kind.trim().to_string();
    }
    if let Some(note) = patch.note {
        entry.note = note.trim().to_string();
    }
    validate_input(&DictInput {
        src: entry.src.clone(),
        dst: entry.dst.clone(),
        kind: entry.kind.clone(),
        note: entry.note.clone(),
    })?;
    Ok(entry)
}

fn target_entry(term: &DictTerm, target: TranslationTarget) -> DictEntry {
    let translation = term.translations.get(target.as_str());
    DictEntry {
        id: translation.map_or(0, |item| item.id),
        src: term.src.clone(),
        dst: translation.map(|item| item.dst.clone()).unwrap_or_default(),
        kind: term.kind.clone(),
        note: translation
            .map(|item| item.note.clone())
            .unwrap_or_default(),
    }
}

fn best_passage(mut passages: Vec<TermPassage>) -> Option<TermPassage> {
    let index = passages
        .iter()
        .position(|passage| !passage.translation.is_empty())
        .unwrap_or_default();
    (index < passages.len()).then(|| passages.swap_remove(index))
}

fn spread<T>(items: Vec<T>, count: usize) -> Vec<T> {
    if items.len() <= count {
        return items;
    }
    let last = items.len() - 1;
    let gaps = count.saturating_sub(1).max(1);
    let picked: Vec<usize> = (0..count).map(|index| index * last / gaps).collect();
    items
        .into_iter()
        .enumerate()
        .filter(|(index, _)| picked.contains(index))
        .map(|(_, item)| item)
        .collect()
}

fn term_passages(chapter: &ChapterRow, originals: &[Paragraph], src: &str) -> Vec<TermPassage> {
    originals
        .iter()
        .enumerate()
        .filter(|(_, paragraph)| contains_term(&paragraph.text.to_lowercase(), src))
        .map(|(index, paragraph)| TermPassage {
            chapter_id: chapter.id.clone(),
            seq: chapter.seq,
            n: index + 1,
            text: paragraph.text.clone(),
            translation: String::new(),
        })
        .collect()
}

fn missing_entry(id: i64) -> TranslationError {
    TranslationError::not_found(format!("dictionary entry {id} does not exist"))
}

fn nth<T>(items: &[T], n: usize) -> TranslationResult<&T> {
    if n == 0 {
        return Err(TranslationError::invalid(
            "paragraph number must be positive",
        ));
    }
    items
        .get(n - 1)
        .ok_or_else(|| TranslationError::invalid(format!("paragraph {n} is out of range")))
}

fn nth_mut<T>(items: &mut [T], n: usize) -> TranslationResult<&mut T> {
    if n == 0 {
        return Err(TranslationError::invalid(
            "paragraph number must be positive",
        ));
    }
    items
        .get_mut(n - 1)
        .ok_or_else(|| TranslationError::invalid(format!("paragraph {n} is out of range")))
}

fn passage_text(raw: &str) -> TranslationResult<String> {
    normalize_paragraph(raw).map_err(|error| TranslationError::invalid(error.detail))
}

fn written_paragraphs(
    texts: &[String],
    originals: &[Paragraph],
    old: Option<&ChapterFile>,
) -> Vec<TranslatedParagraph> {
    texts
        .iter()
        .flat_map(|text| split_paragraphs(text))
        .enumerate()
        .map(|(index, text)| {
            let prior = prior_paragraph(old, index);
            TranslatedParagraph {
                original_hashcheck: originals
                    .get(index)
                    .map(|original| original.hashcheck.clone())
                    .unwrap_or_default(),
                text,
                note: prior.note,
                dismissed: prior.dismissed,
            }
        })
        .collect()
}

fn prior_paragraph(old: Option<&ChapterFile>, index: usize) -> TranslatedParagraph {
    old.and_then(|chapter| chapter.paragraphs.get(index))
        .cloned()
        .unwrap_or_default()
}

fn chapter_translation(chapter: &ChapterFile) -> ChapterTranslation {
    ChapterTranslation {
        title: chapter.title.clone(),
        paragraphs: chapter
            .paragraphs
            .iter()
            .enumerate()
            .map(|(index, paragraph)| PassageTranslation {
                n: index + 1,
                original_hashcheck: paragraph.original_hashcheck.clone(),
                text: paragraph.text.clone(),
                note: paragraph.note.clone(),
            })
            .collect(),
    }
}

pub fn search_translation(
    chapters: &[ChapterRow],
    translation: &NovelTranslation,
    query: &str,
) -> Vec<ChapterMatch> {
    let needle = query.trim().to_lowercase();
    if needle.is_empty() {
        return Vec::new();
    }
    collect_matches(chapters, |chapter, budget| {
        let translated = translation.chapters.get(&chapter.id)?;
        match_translated_chapter(chapter, translated, &needle, budget)
    })
}

fn match_translated_chapter(
    chapter: &ChapterRow,
    translated: &ChapterTranslation,
    needle: &str,
    budget: usize,
) -> Option<ChapterMatch> {
    let title = if translated.title.is_empty() {
        &chapter.title
    } else {
        &translated.title
    };
    let texts = translated
        .paragraphs
        .iter()
        .map(|paragraph| (paragraph.n, paragraph.text.as_str()));
    match_texts(chapter, title, texts, needle, budget)
}
