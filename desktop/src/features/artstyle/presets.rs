use crate::features::artstyle::models::ArtStyle;
use crate::features::artstyle::models::ArtStyleSource;
use std::sync::OnceLock;

pub const DEFAULT_ART_STYLE_ID: &str = "2D_chinese_guofeng";

const PRESETS_JSON: &str = include_str!("presets.json");

static PRESETS: OnceLock<Vec<ArtStyle>> = OnceLock::new();

pub fn presets() -> &'static [ArtStyle] {
    PRESETS.get_or_init(parse_presets)
}

pub fn is_preset(id: &str) -> bool {
    presets().iter().any(|style| style.id == id)
}

fn parse_presets() -> Vec<ArtStyle> {
    let mut styles: Vec<ArtStyle> =
        serde_json::from_str(PRESETS_JSON).expect("bundled art style presets are valid");
    for style in &mut styles {
        style.source = ArtStyleSource::Preset;
    }
    styles
}
