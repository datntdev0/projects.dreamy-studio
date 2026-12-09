use serde::Deserialize;
use std::fmt;
use std::process::Command;
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::Duration;

use crate::shared::process::hide_window;
use crate::shared::process::output_with_timeout;

const QUERY_TIMEOUT: Duration = Duration::from_secs(20);
const QUERY_SCRIPT: &str = "Get-CimInstance Win32_VideoController | ForEach-Object { '{0}|{1}' -f $_.Name, $_.DriverVersion }";
const FIELD_SEPARATOR: char = '|';
const VENDOR_TOKEN: &str = "NVIDIA";
const TURING_FIRST_GEFORCE: u32 = 1600;
const TURING_FIRST_MX: u32 = 400;
const WMI_VERSION_PARTS: usize = 4;
const WMI_BUILD_DIGITS: usize = 4;
const PUBLIC_DIGITS: usize = 5;
const MINOR_DIGITS: usize = 2;
const MINOR_SCALE: u32 = 100;
const RTX_TOKEN: &str = "RTX";
const TITAN_TOKEN: &str = "TITAN";
const GEFORCE_PREFIXES: [&str; 4] = ["GTX", "GT", "GTS", "GEFORCE"];
const LEGACY_PROFESSIONAL_PREFIXES: [&str; 7] = ["M", "K", "P", "V", "GV", "QUADRO", "FX"];
const MX_PREFIX: &str = "MX";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub enum GpuClass {
    #[serde(rename = "nvidia-legacy")]
    NvidiaLegacy,
    #[serde(rename = "nvidia-current")]
    NvidiaCurrent,
}

impl GpuClass {
    pub fn as_str(self) -> &'static str {
        match self {
            GpuClass::NvidiaLegacy => "nvidia-legacy",
            GpuClass::NvidiaCurrent => "nvidia-current",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
#[serde(try_from = "String")]
pub struct DriverVersion {
    major: u32,
    minor: u32,
}

impl DriverVersion {
    pub fn from_public(text: &str) -> Option<Self> {
        let (major, minor) = text.trim().split_once('.')?;
        Some(Self {
            major: major.parse().ok()?,
            minor: scaled_minor(minor)?,
        })
    }

    pub fn from_wmi(text: &str) -> Option<Self> {
        let parts: Vec<&str> = text.trim().split('.').collect();
        if parts.len() != WMI_VERSION_PARTS || parts.iter().any(|part| part.parse::<u32>().is_err())
        {
            return None;
        }
        let digits = format!(
            "{}{:0>width$}",
            parts[2],
            parts[3],
            width = WMI_BUILD_DIGITS
        );
        let tail = digits.get(digits.len().checked_sub(PUBLIC_DIGITS)?..)?;
        let (major, minor) = tail.split_at(PUBLIC_DIGITS - MINOR_DIGITS);
        Some(Self {
            major: major.parse().ok()?,
            minor: minor.parse().ok()?,
        })
    }
}

fn scaled_minor(text: &str) -> Option<u32> {
    let value: u32 = text.parse().ok()?;
    match text.len() {
        1 => Some(value * (MINOR_SCALE / 10)),
        MINOR_DIGITS => Some(value),
        _ => None,
    }
}

impl TryFrom<String> for DriverVersion {
    type Error = String;

    fn try_from(text: String) -> Result<Self, Self::Error> {
        Self::from_public(&text).ok_or_else(|| format!("invalid driver version {text}"))
    }
}

impl fmt::Display for DriverVersion {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}.{:02}", self.major, self.minor)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NvidiaAdapter {
    pub name: String,
    pub class: GpuClass,
    pub driver: Option<DriverVersion>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct HardwareProfile {
    pub nvidia: Vec<NvidiaAdapter>,
}

impl HardwareProfile {
    pub fn parse(listing: &str) -> Self {
        Self {
            nvidia: listing.lines().filter_map(parse_adapter).collect(),
        }
    }

    pub fn detect() -> Self {
        query_listing()
            .map(|text| Self::parse(&text))
            .unwrap_or_default()
    }

    pub fn has_class(&self, class: GpuClass) -> bool {
        self.nvidia.iter().any(|adapter| adapter.class == class)
    }

    pub fn oldest_driver(&self) -> Option<DriverVersion> {
        self.nvidia
            .iter()
            .filter_map(|adapter| adapter.driver)
            .min()
    }

    pub fn summary(&self) -> String {
        if self.nvidia.is_empty() {
            return "no nvidia adapter".to_string();
        }
        self.nvidia
            .iter()
            .map(describe_adapter)
            .collect::<Vec<_>>()
            .join("; ")
    }
}

pub fn hardware() -> &'static HardwareProfile {
    static PROFILE: OnceLock<HardwareProfile> = OnceLock::new();
    PROFILE.get_or_init(HardwareProfile::detect)
}

fn describe_adapter(adapter: &NvidiaAdapter) -> String {
    let driver = adapter
        .driver
        .map_or_else(|| "unknown".to_string(), |driver| driver.to_string());
    format!(
        "{} class={} driver={driver}",
        adapter.name,
        adapter.class.as_str()
    )
}

fn query_listing() -> Option<String> {
    if !cfg!(windows) {
        return None;
    }
    let mut command = Command::new("powershell");
    command
        .args(["-NoProfile", "-NonInteractive", "-Command", QUERY_SCRIPT])
        .stdin(Stdio::null());
    hide_window(&mut command);
    let output = output_with_timeout(&mut command, QUERY_TIMEOUT).ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

fn parse_adapter(line: &str) -> Option<NvidiaAdapter> {
    let (name, version) = line.split_once(FIELD_SEPARATOR)?;
    let name = name.trim();
    if !name.to_uppercase().contains(VENDOR_TOKEN) {
        return None;
    }
    Some(NvidiaAdapter {
        name: name.to_string(),
        class: classify(name),
        driver: DriverVersion::from_wmi(version),
    })
}

pub fn classify(name: &str) -> GpuClass {
    if is_legacy(&tokenize(name)) {
        GpuClass::NvidiaLegacy
    } else {
        GpuClass::NvidiaCurrent
    }
}

fn is_legacy(tokens: &[String]) -> bool {
    let has = |wanted: &str| tokens.iter().any(|token| token == wanted);
    if has(RTX_TOKEN) {
        return false;
    }
    if has(TITAN_TOKEN) {
        return true;
    }
    let Some(position) = tokens.iter().position(|token| is_number(token)) else {
        return false;
    };
    let Some(prefix) = position.checked_sub(1).map(|index| tokens[index].as_str()) else {
        return false;
    };
    let Ok(number) = tokens[position].parse::<u32>() else {
        return false;
    };
    if GEFORCE_PREFIXES.contains(&prefix) {
        return number < TURING_FIRST_GEFORCE;
    }
    if prefix == MX_PREFIX {
        return number < TURING_FIRST_MX;
    }
    LEGACY_PROFESSIONAL_PREFIXES.contains(&prefix)
}

fn is_number(token: &str) -> bool {
    !token.is_empty() && token.chars().all(|character| character.is_ascii_digit())
}

fn tokenize(name: &str) -> Vec<String> {
    let mut tokens: Vec<String> = Vec::new();
    let mut previous: Option<char> = None;
    for character in name.to_uppercase().chars() {
        if !character.is_ascii_alphanumeric() {
            previous = None;
            continue;
        }
        let same_kind =
            previous.is_some_and(|last| last.is_ascii_digit() == character.is_ascii_digit());
        match tokens.last_mut() {
            Some(token) if same_kind => token.push(character),
            _ => tokens.push(character.to_string()),
        }
        previous = Some(character);
    }
    tokens
}
