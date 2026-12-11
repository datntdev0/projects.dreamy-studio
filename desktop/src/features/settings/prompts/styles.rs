use crate::features::project::service::ProjectWorkspace;
use crate::features::settings::prompts::models::PromptBuiltinStyles;
use crate::features::settings::prompts::models::PromptStyleDef;
use crate::features::settings::prompts::service::PromptWorkspace;
use crate::models::error::AppError;
use crate::models::error::AppResult;

pub const DEFAULT_STYLE_ID: &str = "xianxia-anime";

const BUILTIN_STYLES: [(&str, &str, &str); 6] = [
    (
        "anime",
        "Japanese anime, cel-shading, clean line art, flat bright colors",
        "",
    ),
    (
        DEFAULT_STYLE_ID,
        "Chinese xianxia anime concept art, clean line art, soft flat colors",
        "",
    ),
    (
        "chibi-2d",
        "Chibi style 2D illustration, 2-head-tall proportions, cute rounded shapes, clean line art, flat pastel colors",
        "",
    ),
    (
        "chibi-3d",
        "Chibi style 3D render, 2-head-tall proportions, cute rounded shapes, soft studio lighting, pastel colors, vinyl toy look",
        "2D flat look, realistic proportions",
    ),
    (
        "donghua-3d",
        "Chinese 3D donghua style, xianxia aesthetic, stylized semi-realistic 3D render, porcelain skin, flowing layered hanfu with silk details, cinematic rim lighting, rich saturated colors, Unreal Engine quality",
        "photorealistic photo look, 2D flat anime look",
    ),
    (
        "cartoon-3d",
        "3D cartoon render, Pixar-style, soft global illumination, detailed materials",
        "",
    ),
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedStyle {
    pub text: String,
    pub avoid: String,
}

impl ResolvedStyle {
    pub fn prompt(&self) -> String {
        if self.avoid.is_empty() {
            self.text.clone()
        } else {
            format!("{}. Avoid: {}", self.text, self.avoid)
        }
    }
}

pub fn builtin_styles() -> PromptBuiltinStyles {
    PromptBuiltinStyles {
        default_id: DEFAULT_STYLE_ID.to_string(),
        styles: BUILTIN_STYLES
            .iter()
            .map(|(id, text, avoid)| PromptStyleDef {
                id: id.to_string(),
                text: text.to_string(),
                avoid: avoid.to_string(),
            })
            .collect(),
    }
}

pub fn resolve_art_style(prompts: &PromptWorkspace, id: &str) -> AppResult<ResolvedStyle> {
    let custom = prompts.get()?.styles;
    let id = id.trim();
    let found = custom
        .iter()
        .find(|style| style.id == id)
        .map(|style| (style.text.as_str(), style.avoid.as_str()))
        .or_else(|| builtin_of(id));
    let (text, avoid) = found
        .or_else(|| builtin_of(DEFAULT_STYLE_ID))
        .unwrap_or_default();
    Ok(ResolvedStyle {
        text: text.trim().to_string(),
        avoid: avoid.trim().to_string(),
    })
}

pub fn project_art_style(projects: ProjectWorkspace, project_id: i64) -> AppResult<ResolvedStyle> {
    let art_style = projects.with_project(project_id, |summary, _| {
        Ok::<_, AppError>(summary.art_style.clone())
    })?;
    resolve_art_style(&PromptWorkspace::new(projects), &art_style)
}

fn builtin_of(id: &str) -> Option<(&'static str, &'static str)> {
    BUILTIN_STYLES
        .iter()
        .find(|(builtin, _, _)| *builtin == id)
        .map(|(_, text, avoid)| (*text, *avoid))
}
