use crate::features::preproduction::lookbook::models::LookbookBook;
use crate::features::preproduction::lookbook::models::LookbookEntry;
use crate::features::project::limits::require_count;
use crate::features::project::limits::require_unique_ids;
use crate::models::error::AppResult;

const MAX_GROUPS: usize = 500;
const MAX_ENTRIES: usize = 2000;
const MAX_VARIANTS: usize = 50;
const MAX_VERSIONS: usize = 200;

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
