use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct BrowserSettings {
    pub sessions: BTreeMap<String, BrowserSessionSettings>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct BrowserSessionSettings {
    pub show_window: bool,
    pub checked_at: Option<i64>,
    pub account_hint: String,
    pub signed_in: bool,
    pub models: Vec<String>,
}

impl BrowserSettings {
    pub fn is_empty(&self) -> bool {
        self.sessions.is_empty()
    }

    pub fn session(&self, id: &str) -> BrowserSessionSettings {
        self.sessions.get(id).cloned().unwrap_or_default()
    }
}

impl BrowserSessionSettings {
    pub fn is_default(&self) -> bool {
        *self == Self::default()
    }

    pub fn reset(&self) -> Self {
        Self {
            show_window: self.show_window,
            ..Self::default()
        }
    }
}
