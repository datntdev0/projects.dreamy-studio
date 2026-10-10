use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::preproduction::lookbook::models::LookbookVariant;
use crate::features::project::limits::require_count;
use crate::features::project::limits::require_unique_ids;
use crate::models::error::AppResult;
use sha2::Digest;
use sha2::Sha256;
use uuid::Uuid;

pub const BASE_VARIANT: &str = "base";
pub const MAX_VARIANTS: usize = 50;

const MAX_GROUPS: usize = 500;
const MAX_ENTRIES: usize = 2000;
const MAX_VERSIONS: usize = 200;
const BASE_NAME: &str = "Base";
const ENTRY_ID_PREFIX: &str = "lb";
const ENTRY_ID_DIGITS: usize = 10;
const VARIANT_ID_PREFIX: &str = "v-";

pub fn require_valid_book(book: &LookbookBook) -> AppResult<()> {
    require_count("groups", book.groups.len(), MAX_GROUPS)?;
    require_count("entries", book.entries.len(), MAX_ENTRIES)?;
    require_unique_ids("group", book.groups.iter().map(|group| &group.id))?;
    require_unique_ids("entry", book.entries.iter().map(|entry| &entry.id))?;
    book.entries.iter().try_for_each(require_valid_entry)
}

fn require_valid_entry(entry: &LookbookEntry) -> AppResult<()> {
    let label = format!("variants on entry {:?}", entry.id);
    require_count(&label, entry.variants.len(), MAX_VARIANTS)?;
    require_unique_ids("variant", entry.variants.iter().map(|variant| &variant.id))?;
    entry.variants.iter().try_for_each(|variant| {
        let label = format!("versions on variant {:?}", variant.id);
        require_count(&label, variant.versions.len(), MAX_VERSIONS)
    })
}

pub fn name_key(name: &str) -> String {
    name.trim().to_lowercase()
}

pub fn blank_base() -> LookbookVariant {
    LookbookVariant {
        id: BASE_VARIANT.to_string(),
        name: BASE_NAME.to_string(),
        base: true,
        ..LookbookVariant::default()
    }
}

pub fn new_entry_id() -> String {
    entry_id_of(&Uuid::new_v4().simple().to_string())
}

pub fn seeded_entry_id(book: &LookbookBook, seed: &str) -> String {
    let digest = format!("{:x}", Sha256::digest(seed.as_bytes()));
    let base = entry_id_of(&digest);
    (1..)
        .map(|attempt| suffixed(&base, attempt))
        .find(|id| book.entries.iter().all(|entry| &entry.id != id))
        .unwrap_or(base)
}

pub fn next_variant_id(book: &mut LookbookBook) -> String {
    book.seq += 1;
    format!("{VARIANT_ID_PREFIX}{}", book.seq)
}

fn entry_id_of(hex: &str) -> String {
    format!("{ENTRY_ID_PREFIX}{}", &hex[..ENTRY_ID_DIGITS])
}

fn suffixed(base: &str, attempt: usize) -> String {
    if attempt == 1 {
        base.to_string()
    } else {
        format!("{base}-{attempt}")
    }
}
