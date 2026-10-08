use crate::features::assistant::catalog::EDITABLE_SKILLS;
use crate::features::assistant::catalog::MCP_SKILL;
use crate::features::assistant::catalog::SCRIPTING_SKILL;
use crate::features::assistant::catalog::Skill;
use crate::features::assistant::catalog::SkillText;
use crate::features::assistant::catalog::default_skill;
use crate::features::assistant::catalog::mcp_skill;
use crate::features::assistant::catalog::skill_file;
use crate::features::novel::files::write_atomic;
use crate::features::settings::home::install_present_skills;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::path::PathBuf;

const VERSIONS_FILE: &str = "skills.json";
const DESCRIPTION_LIMIT: usize = 500;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillDefault {
    pub skill: String,
    pub description: String,
    pub content: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SkillVersion {
    pub id: String,
    pub skill: String,
    pub name: String,
    pub description: String,
    pub content: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SkillVersionsFile {
    pub versions: Vec<SkillVersion>,
    pub active: BTreeMap<String, String>,
}

pub fn skill_defaults() -> Vec<SkillDefault> {
    EDITABLE_SKILLS
        .iter()
        .filter_map(|skill| skill_default(skill))
        .collect()
}

pub fn read_versions(data_dir: &Path) -> SkillVersionsFile {
    fs::read_to_string(versions_path(data_dir))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save_versions(data_dir: &Path, file: SkillVersionsFile) -> Result<(), String> {
    let path = versions_path(data_dir);
    let json = serde_json::to_string_pretty(&file).map_err(|error| error.to_string())?;
    write_atomic(&path, json.as_bytes())
        .map_err(|error| format!("cannot write {}: {error}", path.display()))?;
    reinstall(data_dir)
}

pub fn assistant_skills(cli_id: &str, data_dir: &Path) -> Vec<Skill> {
    let Some(mcp) = mcp_skill(cli_id) else {
        return Vec::new();
    };
    let versions = read_versions(data_dir);
    let mut skills = vec![Skill {
        name: MCP_SKILL,
        file: mcp.to_string(),
    }];
    skills.extend(
        EDITABLE_SKILLS
            .iter()
            .filter_map(|name| installed_skill(&versions, name)),
    );
    skills
}

pub fn scripting_rules(data_dir: &Path) -> String {
    active_text(&read_versions(data_dir), SCRIPTING_SKILL)
        .map(|text| text.content)
        .unwrap_or_default()
}

fn skill_default(skill: &str) -> Option<SkillDefault> {
    let text = default_skill(skill)?;
    Some(SkillDefault {
        skill: skill.to_string(),
        description: text.description,
        content: text.content,
    })
}

fn installed_skill(versions: &SkillVersionsFile, name: &'static str) -> Option<Skill> {
    let text = active_text(versions, name)?;
    Some(Skill {
        name,
        file: skill_file(name, &text),
    })
}

fn active_text(versions: &SkillVersionsFile, skill: &str) -> Option<SkillText> {
    let default = default_skill(skill)?;
    let Some(version) = active_version(versions, skill) else {
        return Some(default);
    };
    Some(SkillText {
        description: clean_description(&version.description).unwrap_or(default.description),
        content: clean_content(&version.content).unwrap_or(default.content),
    })
}

fn active_version<'a>(versions: &'a SkillVersionsFile, skill: &str) -> Option<&'a SkillVersion> {
    let id = versions.active.get(skill)?;
    versions
        .versions
        .iter()
        .find(|version| version.skill == skill && &version.id == id)
}

fn clean_description(description: &str) -> Option<String> {
    let words = description.split_whitespace().collect::<Vec<_>>().join(" ");
    let limited: String = words.chars().take(DESCRIPTION_LIMIT).collect();
    Some(limited).filter(|text| !text.is_empty())
}

fn clean_content(content: &str) -> Option<String> {
    Some(content.trim().to_string()).filter(|text| !text.is_empty())
}

fn versions_path(data_dir: &Path) -> PathBuf {
    data_dir.join(VERSIONS_FILE)
}

fn reinstall(data_dir: &Path) -> Result<(), String> {
    let errors = install_present_skills(data_dir);
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}
