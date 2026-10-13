use serde::Deserialize;
use std::path::Path;
use std::path::PathBuf;
use std::sync::OnceLock;

use crate::infra::startup::gpu::DriverVersion;
use crate::infra::startup::gpu::GpuClass;
use crate::infra::startup::gpu::HardwareProfile;
use crate::infra::startup::gpu::hardware;
use crate::shared::config::AppConfig;

#[cfg(debug_assertions)]
const MANIFEST_OVERRIDE_VAR: &str = "DREAMY_SETUP_MANIFEST";
const MANIFEST_TEXT: &str = include_str!("../../../setup.manifest.json");
const DOWNLOADS_DIR: &str = ".downloads";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ItemGroup {
    Runtime,
    Toolbox,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub enum ArchiveFormat {
    #[serde(rename = "tar.gz")]
    TarGz,
    #[serde(rename = "zip")]
    Zip,
    #[serde(rename = "raw")]
    Raw,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HashAlgorithm {
    Sha256,
    Sha512,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemVariant {
    pub id: String,
    #[serde(default)]
    pub gpu: Option<GpuClass>,
    #[serde(default)]
    pub nvidia_driver_below: Option<DriverVersion>,
    pub version: String,
    pub file: String,
    pub urls: Vec<String>,
    pub sha256: String,
    pub size: u64,
    pub root: String,
}

impl ItemVariant {
    pub fn matches(&self, hardware: &HardwareProfile) -> bool {
        let by_class = self.gpu.is_some_and(|class| hardware.has_class(class));
        let by_driver = self.nvidia_driver_below.is_some_and(|limit| {
            hardware
                .oldest_driver()
                .is_some_and(|driver| driver < limit)
        });
        by_class || by_driver
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestItem {
    pub id: String,
    pub group: ItemGroup,
    pub version: String,
    pub build: String,
    pub file: String,
    pub urls: Vec<String>,
    #[serde(default)]
    pub sha256: String,
    #[serde(default)]
    pub sha512: String,
    pub size: u64,
    pub format: ArchiveFormat,
    pub root: String,
    #[serde(default)]
    pub include: Vec<String>,
    pub entry: String,
    #[serde(default)]
    pub on_demand: bool,
    #[serde(default)]
    pub packages: Vec<String>,
    #[serde(default)]
    pub variants: Vec<ItemVariant>,
    #[serde(skip)]
    pub variant: String,
}

impl ManifestItem {
    pub fn group_dir<'a>(&self, config: &'a AppConfig) -> &'a Path {
        match self.group {
            ItemGroup::Runtime => &config.runtime_dir,
            ItemGroup::Toolbox => &config.toolbox_dir,
        }
    }

    pub fn install_dir(&self, config: &AppConfig) -> PathBuf {
        self.group_dir(config).join(&self.id)
    }

    pub fn executable(&self, config: &AppConfig) -> PathBuf {
        self.install_dir(config).join(&self.entry)
    }

    pub fn downloads_dir(&self, config: &AppConfig) -> PathBuf {
        self.group_dir(config).join(DOWNLOADS_DIR)
    }

    pub fn algorithm(&self) -> HashAlgorithm {
        if self.sha512.is_empty() {
            HashAlgorithm::Sha256
        } else {
            HashAlgorithm::Sha512
        }
    }

    pub fn digest(&self) -> &str {
        match self.algorithm() {
            HashAlgorithm::Sha256 => &self.sha256,
            HashAlgorithm::Sha512 => &self.sha512,
        }
    }

    pub fn display_version(&self) -> String {
        if self.variant.is_empty() {
            format!("{} {}", self.version, self.build)
        } else {
            format!("{} {} ({})", self.version, self.build, self.variant)
        }
    }

    pub fn resolved(&self, hardware: &HardwareProfile) -> Self {
        match self
            .variants
            .iter()
            .find(|variant| variant.matches(hardware))
        {
            Some(variant) => self.pinned(variant),
            None => self.clone(),
        }
    }

    fn pinned(&self, variant: &ItemVariant) -> Self {
        Self {
            version: variant.version.clone(),
            file: variant.file.clone(),
            urls: variant.urls.clone(),
            sha256: variant.sha256.clone(),
            sha512: String::new(),
            size: variant.size,
            root: variant.root.clone(),
            variants: Vec::new(),
            variant: variant.id.clone(),
            ..self.clone()
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct SetupManifest {
    pub items: Vec<ManifestItem>,
}

impl SetupManifest {
    pub fn parse(text: &str) -> Result<Self, String> {
        serde_json::from_str(text).map_err(|error| error.to_string())
    }

    pub fn resolved(&self, hardware: &HardwareProfile) -> Self {
        Self {
            items: self
                .items
                .iter()
                .map(|item| item.resolved(hardware))
                .collect(),
        }
    }

    pub fn has_variants(&self) -> bool {
        self.items.iter().any(|item| !item.variants.is_empty())
    }

    pub fn startup(&self) -> Self {
        Self {
            items: self
                .items
                .iter()
                .filter(|item| !item.on_demand)
                .cloned()
                .collect(),
        }
    }

    pub fn item(&self, id: &str) -> Option<&ManifestItem> {
        self.items.iter().find(|item| item.id == id)
    }
}

pub fn manifest() -> &'static SetupManifest {
    static MANIFEST: OnceLock<SetupManifest> = OnceLock::new();
    MANIFEST.get_or_init(resolve_embedded)
}

fn resolve_embedded() -> SetupManifest {
    let manifest = embedded();
    if manifest.has_variants() {
        manifest.resolved(hardware())
    } else {
        manifest
    }
}

fn embedded() -> SetupManifest {
    match SetupManifest::parse(&manifest_text()) {
        Ok(manifest) => manifest,
        Err(error) => panic!("setup manifest is invalid: {error}"),
    }
}

#[cfg(debug_assertions)]
fn manifest_text() -> String {
    match std::env::var_os(MANIFEST_OVERRIDE_VAR) {
        Some(path) => std::fs::read_to_string(&path)
            .unwrap_or_else(|error| panic!("cannot read {MANIFEST_OVERRIDE_VAR}: {error}")),
        None => MANIFEST_TEXT.to_string(),
    }
}

#[cfg(not(debug_assertions))]
fn manifest_text() -> String {
    MANIFEST_TEXT.to_string()
}

pub fn executable_of(config: &AppConfig, id: &str) -> Option<PathBuf> {
    manifest().item(id).map(|item| item.executable(config))
}

pub fn installed_executable(config: &AppConfig, id: &str) -> Option<PathBuf> {
    executable_of(config, id).filter(|path| path.is_file())
}

#[cfg(test)]
#[path = "../../../test/infra/startup/manifest.test.rs"]
mod tests;
