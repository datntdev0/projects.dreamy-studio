use crate::features::browser::models::BrowserError;
use crate::features::browser::models::BrowserErrorCode;
use crate::features::browser::models::GOOGLE_FLOW;
use crate::features::browser::service::BrowserSessionService;
use serde::Deserialize;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

const IMAGE_OP: &str = "flow.generateImage";
const IMAGE_STAGES: [(&str, u8, u8); 6] = [
    ("project", 0, 5),
    ("settings", 5, 10),
    ("session", 10, 15),
    ("upload", 15, 30),
    ("generating", 30, 90),
    ("downloading", 90, 100),
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowImageRequest {
    pub project_name: String,
    pub flow_project_id: Option<String>,
    pub model: String,
    pub aspect: String,
    pub prompt: String,
    pub images: Vec<PathBuf>,
    pub out: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowImageResult {
    pub flow_project_id: String,
    pub media_id: String,
    pub workflow_id: String,
    pub remote_url: String,
    pub width: u32,
    pub height: u32,
    pub mime: String,
    #[serde(default)]
    pub prompt: String,
    #[serde(default)]
    pub reused_images: usize,
}

impl BrowserSessionService {
    pub fn generate_image(
        &self,
        request: &FlowImageRequest,
        progress: &dyn Fn(u8),
        cancel: &AtomicBool,
    ) -> Result<FlowImageResult, BrowserError> {
        let args = serde_json::to_value(request).map_err(BrowserError::internal)?;
        let report = |stage: &str, value: f64| {
            if let Some(overall) = image_progress(stage, value) {
                progress(overall);
            }
        };
        let result = self.perform(GOOGLE_FLOW, IMAGE_OP, args, &report, cancel)?;
        serde_json::from_value(result).map_err(|error| {
            BrowserError::new(
                BrowserErrorCode::ProviderChanged,
                format!("Unexpected Google Flow result: {error}"),
            )
        })
    }
}

fn image_progress(stage: &str, value: f64) -> Option<u8> {
    let (_, start, end) = IMAGE_STAGES.iter().find(|(name, _, _)| *name == stage)?;
    let span = f64::from(end - start) * value.clamp(0.0, 100.0) / 100.0;
    Some(start + span.round() as u8)
}
