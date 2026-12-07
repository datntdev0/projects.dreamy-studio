use crate::features::storyboard::models::StoryboardCharacter;
use crate::features::storyboard::rules::PANELS_MAX;

const INTRO: &str = "Create a storyboard on the 3x3 grid layout of Image 1. Keep the grid borders, panel size and order
(left to right, top to bottom) exactly as Image 1.
Draw every character as the simple lineart figure from Image 2: same body proportions and line style,
no facial details, no clothing, no hair. Each character is filled with one unique flat color and keeps
that color in every panel.";
const CHARACTERS_HEADER: &str = "Character colors:";
const DESCRIPTION_HEADER: &str = "Scene description:";
const OUTRO: &str =
    "Rough sketch quality, monochrome lineart backgrounds, clear silhouettes and staging,
consistent character scale across panels, small panel number at the top-left corner of each drawn panel.
Avoid: detailed rendering, realistic faces, shading, text other than panel numbers,
swapped or mixed character colors, characters crossing panel borders.";

pub fn storyboard_prompt(description: &str, characters: &[StoryboardCharacter]) -> String {
    let mut lines = vec![INTRO.to_string()];
    if !characters.is_empty() {
        lines.push(CHARACTERS_HEADER.to_string());
        lines.extend(characters.iter().map(character_line));
    }
    lines.push(DESCRIPTION_HEADER.to_string());
    lines.push(description.trim().to_string());
    lines.push(breakdown_line());
    lines.push(OUTRO.to_string());
    lines.join("\n")
}

fn character_line(character: &StoryboardCharacter) -> String {
    format!("- {}: {}", character.name.trim(), character.color.trim())
}

fn breakdown_line() -> String {
    format!(
        "Break the scene description into at most {PANELS_MAX} sequential shots, one shot per panel,
following the story order from panel 1. Pick the shot type and camera angle that tell each beat best.
Use only as many panels as the scene needs; leave every unused panel plain white inside its borders."
    )
}
