use crate::features::artstyle::composer::PromptComposer;
use crate::features::artstyle::models::ArtGenerateRequest;
use crate::features::artstyle::models::ArtGenerateResult;
use crate::features::artstyle::models::ArtStyle;
use crate::features::artstyle::models::ArtStyleFile;
use crate::features::artstyle::models::ArtStyleSource;
use crate::features::artstyle::presets::is_preset;
use crate::features::artstyle::presets::presets;
use crate::features::artstyle::rules::normalized;
use crate::features::artstyle::rules::recipe_of;
use crate::features::artstyle::rules::require_valid_input;
use crate::features::artstyle::rules::require_valid_style;
use crate::features::project::files::write_json;
use crate::features::project::models::ProjectError;
use crate::features::project::models::ProjectResult;
use crate::features::settings::repository::SettingsRepository;
use crate::features::workspace::settings::WorkspaceSettingsFile;
use chrono::Utc;
use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::sync::PoisonError;
use uuid::Uuid;

const SECTION_KEY: &str = "artStyles";
const FILE_FORMAT: &str = "dreamy-art-style";
const FILE_VERSION: u32 = 1;
const ID_MAX: usize = 64;

pub struct ArtStyleService {
    gate: Mutex<()>,
    composer: PromptComposer,
}

impl ArtStyleService {
    pub fn new(repository: SettingsRepository) -> Self {
        Self {
            gate: Mutex::new(()),
            composer: PromptComposer::new(repository),
        }
    }

    pub fn list(&self, dir: &Path) -> ProjectResult<Vec<ArtStyle>> {
        all_styles(dir)
    }

    pub fn find(&self, dir: &Path, id: &str) -> ProjectResult<ArtStyle> {
        self.list(dir)?
            .into_iter()
            .find(|style| style.id == id)
            .ok_or_else(|| ProjectError::not_found("art style no longer exists"))
    }

    pub fn save(&self, dir: &Path, style: ArtStyle) -> ProjectResult<ArtStyle> {
        require_custom_id(&style.id)?;
        let mut style = normalized(style);
        require_valid_style(&style)?;
        style.source = ArtStyleSource::Custom;
        style.updated_at = Utc::now().to_rfc3339();
        let _guard = self.gate.lock().unwrap_or_else(PoisonError::into_inner);
        let mut customs = read_customs(dir)?;
        upsert(&mut customs, style.clone());
        write_customs(dir, &customs)?;
        Ok(style)
    }

    pub fn delete(&self, dir: &Path, id: &str) -> ProjectResult<()> {
        require_custom_id(id)?;
        let _guard = self.gate.lock().unwrap_or_else(PoisonError::into_inner);
        let mut customs = read_customs(dir)?;
        customs.retain(|style| style.id != id);
        write_customs(dir, &customs)
    }

    pub fn import(&self, dir: &Path, path: &Path) -> ProjectResult<ArtStyle> {
        let mut style = read_style_file(path)?;
        style.id = new_style_id();
        self.save(dir, style)
    }

    pub fn export(&self, dir: &Path, id: &str, path: &Path) -> ProjectResult<()> {
        let style = self.find(dir, id)?;
        write_json(
            path,
            &ArtStyleFile {
                format: FILE_FORMAT.to_string(),
                version: FILE_VERSION,
                style,
            },
        )
    }

    pub fn generate(
        &self,
        dir: &Path,
        request: ArtGenerateRequest,
    ) -> ProjectResult<ArtGenerateResult> {
        let style = self.find(dir, &request.style_id)?;
        require_valid_input(request.kind, &request.input)?;
        let recipe = recipe_of(&style, request.kind)
            .filter(|recipe| !recipe.instruction.trim().is_empty())
            .ok_or_else(|| {
                ProjectError::invalid(format!(
                    "the {} recipe of {} is empty",
                    request.kind.as_str(),
                    style.name
                ))
            })?;
        let (prompt, provider) =
            self.composer
                .compose(&style, request.kind, recipe, &request.input)?;
        Ok(ArtGenerateResult { prompt, provider })
    }
}

pub fn all_styles(dir: &Path) -> ProjectResult<Vec<ArtStyle>> {
    let mut styles = presets().to_vec();
    styles.extend(read_customs(dir)?);
    Ok(styles)
}

fn require_custom_id(id: &str) -> ProjectResult<()> {
    if is_preset(id) {
        return Err(ProjectError::invalid(
            "bundled art styles cannot be changed",
        ));
    }
    Ok(())
}

fn read_customs(dir: &Path) -> ProjectResult<Vec<ArtStyle>> {
    let mut customs: Vec<ArtStyle> = WorkspaceSettingsFile::new(dir).read_section(SECTION_KEY)?;
    for style in &mut customs {
        style.source = ArtStyleSource::Custom;
    }
    Ok(customs)
}

fn write_customs(dir: &Path, customs: &[ArtStyle]) -> ProjectResult<()> {
    WorkspaceSettingsFile::new(dir).write_section(SECTION_KEY, &customs)
}

fn upsert(customs: &mut Vec<ArtStyle>, style: ArtStyle) {
    match customs.iter_mut().find(|existing| existing.id == style.id) {
        Some(existing) => *existing = style,
        None => customs.push(style),
    }
}

fn read_style_file(path: &Path) -> ProjectResult<ArtStyle> {
    let text = fs::read_to_string(path)?;
    let file: ArtStyleFile = serde_json::from_str(&text).map_err(|_| not_a_style())?;
    if file.format != FILE_FORMAT {
        return Err(not_a_style());
    }
    Ok(file.style)
}

fn not_a_style() -> ProjectError {
    ProjectError::invalid("file is not a Dreamy art style")
}

fn new_style_id() -> String {
    let id = format!("custom-{}", Uuid::new_v4().simple());
    id.chars().take(ID_MAX).collect()
}
