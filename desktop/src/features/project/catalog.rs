use crate::features::project::models::ProjectCatalog;
use crate::features::project::models::ProjectModuleDef;
use crate::features::project::models::ProjectTemplateDef;

static MODULES: [ProjectModuleDef; 7] = [
    module("scripting", "pre", "pen", true),
    module("world", "pre", "cube", false),
    module("lookbook", "pre", "layers", true),
    module("audiobook", "prod", "mic", true),
    module("storybook", "prod", "image", true),
    module("canvas", "prod", "nodes", true),
    module("exporter", "post", "film", true),
];

static TEMPLATES: [ProjectTemplateDef; 3] = [
    ProjectTemplateDef {
        id: "audiobook",
        icon: "mic",
        modules: &[
            "scripting",
            "lookbook",
            "audiobook",
            "storybook",
            "exporter",
        ],
        enabled: true,
        requires_novel: true,
        uses_novel: true,
    },
    ProjectTemplateDef {
        id: "filmseries",
        icon: "film",
        modules: &["scripting", "world", "lookbook", "canvas", "exporter"],
        enabled: false,
        requires_novel: false,
        uses_novel: true,
    },
    ProjectTemplateDef {
        id: "blank",
        icon: "folder",
        modules: &[
            "scripting",
            "lookbook",
            "audiobook",
            "storybook",
            "exporter",
        ],
        enabled: true,
        requires_novel: false,
        uses_novel: false,
    },
];

const fn module(
    id: &'static str,
    stage: &'static str,
    icon: &'static str,
    implemented: bool,
) -> ProjectModuleDef {
    ProjectModuleDef {
        id,
        stage,
        icon,
        implemented,
    }
}

pub fn project_catalog() -> ProjectCatalog {
    ProjectCatalog {
        modules: MODULES.to_vec(),
        templates: TEMPLATES.to_vec(),
    }
}

fn template_def(template: &str) -> Option<&'static ProjectTemplateDef> {
    TEMPLATES.iter().find(|def| def.id == template)
}

pub fn template_modules(template: &str) -> Vec<String> {
    template_def(template)
        .map(|def| def.modules.iter().map(|id| (*id).to_string()).collect())
        .unwrap_or_default()
}

pub fn uses_novel(template: &str) -> bool {
    template_def(template).is_some_and(|def| def.uses_novel)
}

pub fn is_creatable(template: &str) -> bool {
    template_def(template).is_some_and(|def| def.enabled)
}
