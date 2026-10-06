use crate::features::library::models::LibraryVoice;
use crate::features::library::models::VoiceEngineKind;
use crate::features::library::models::VoiceGender;
use crate::features::preproduction::scripting::models::CastMember;
use crate::features::preproduction::scripting::models::ScriptUnit;
use crate::features::production::audiobook::files::AudiobookFiles;
use crate::features::production::audiobook::models::Audiobook;
use crate::features::production::audiobook::models::AudiobookConfig;
use crate::features::production::audiobook::models::SPEED_DEFAULT;
use crate::features::production::audiobook::models::SpeakerVoice;
use crate::features::production::audiobook::rules::DIALOGUE_TYPE;
use crate::features::production::audiobook::rules::NARRATOR_ID;
use crate::features::production::audiobook::rules::speaker_of;
use crate::features::production::audiobook::rules::voiced_blocks;
use crate::features::production::audiobook::service::AudiobookWorkspace;
use crate::features::project::models::ProjectSummary;
use crate::features::workflow::agent::ask_json;
use crate::features::workflow::scheduler::SERIAL_CONCURRENCY;
use crate::features::workflow::scheduler::StepContext;
use crate::features::workflow::scheduler::StepFailure;
use crate::features::workflow::scheduler::StepOutput;
use crate::features::workflow::scheduler::StepRunner;
use crate::features::workflow::source;
use crate::features::workflow::steps;
use crate::features::workflow::steps::script::blocks_of;
use crate::features::workflow::steps::script::voiced_unit;
use crate::mcp::sources::project_cast;
use serde::Deserialize;
use serde_json::json;
use std::collections::BTreeMap;

const VOICES_PROMPT: &str = include_str!("../prompts/voices.md");
const PURPOSE: &str = "workflow voices";
const VIETNAMESE: &str = "vi";
const SAMPLE_LINES: usize = 3;

pub struct VoicesStep;

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct GenderReply {
    speakers: Vec<SpeakerGender>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct SpeakerGender {
    id: String,
    gender: Option<String>,
}

struct Casting {
    voices: BTreeMap<String, SpeakerVoice>,
    assigned: BTreeMap<String, i64>,
}

impl Casting {
    fn give(&mut self, speaker: &str, voice: SpeakerVoice) {
        if let Some(id) = voice.voice {
            self.assigned.insert(speaker.to_string(), id);
        }
        self.voices.insert(speaker.to_string(), voice);
    }

    fn usage(&self) -> BTreeMap<i64, usize> {
        let mut usage = BTreeMap::new();
        for id in self.voices.values().filter_map(|voice| voice.voice) {
            *usage.entry(id).or_insert(0) += 1;
        }
        usage
    }
}

impl StepRunner for VoicesStep {
    fn concurrency(&self, _parallel: usize) -> usize {
        SERIAL_CONCURRENCY
    }

    fn run(&self, ctx: &StepContext) -> Result<StepOutput, StepFailure> {
        let sources = steps::sources(ctx)?;
        let project_id = ctx.job.project_id;
        let project = source::project_of(&sources, project_id).map_err(steps::failure)?;
        let saved = voiced_unit(&sources, project_id, &ctx.job.chapter().id)?;
        let book =
            book_of(&audiobook_files(ctx).map_err(steps::failure)?).map_err(steps::failure)?;
        let library = ctx.host.voices().map_err(steps::failure)?;
        let speakers = unit_speakers(&saved.unit);
        let pending: Vec<String> = speakers
            .iter()
            .filter(|speaker| !has_library_voice(&book.voices, speaker, &library))
            .cloned()
            .collect();
        let mut casting = Casting {
            voices: book.voices.clone(),
            assigned: BTreeMap::new(),
        };
        if !pending.is_empty() {
            ctx.reporter.progress(10, "Gán giọng");
            let cast = project_cast(&saved.script);
            assign_voices(
                ctx,
                &project,
                &saved.unit,
                &cast,
                &pending,
                &library,
                &mut casting,
            )?;
            save_voices(ctx, casting.voices.clone())?;
        }
        Ok(voices_output(&speakers, &casting.assigned))
    }
}

pub fn audiobook_files(ctx: &StepContext) -> Result<AudiobookFiles, String> {
    let projects = ctx.host.projects().map_err(|error| error.to_string())?;
    let dir = projects
        .project_dir(ctx.job.project_id)
        .map_err(|error| error.to_string())?;
    Ok(AudiobookFiles::new(&dir))
}

pub fn book_of(files: &AudiobookFiles) -> Result<Audiobook, String> {
    files
        .read_book()
        .map(Option::unwrap_or_default)
        .map_err(|error| error.to_string())
}

pub fn unit_speakers(unit: &ScriptUnit) -> Vec<String> {
    let mut speakers: Vec<String> = Vec::new();
    for speaker in voiced_blocks(unit).filter_map(speaker_of) {
        if !speakers.iter().any(|known| known == speaker) {
            speakers.push(speaker.to_string());
        }
    }
    speakers
}

pub fn voice_of(voices: &BTreeMap<String, SpeakerVoice>, speaker: &str) -> Option<i64> {
    voices.get(speaker).and_then(|voice| voice.voice)
}

pub fn in_library(library: &[LibraryVoice], voice_id: i64) -> bool {
    library.iter().any(|voice| voice.id == voice_id)
}

fn has_library_voice(
    voices: &BTreeMap<String, SpeakerVoice>,
    speaker: &str,
    library: &[LibraryVoice],
) -> bool {
    voice_of(voices, speaker).is_some_and(|id| in_library(library, id))
}

fn assign_voices(
    ctx: &StepContext,
    project: &ProjectSummary,
    unit: &ScriptUnit,
    cast: &[CastMember],
    pending: &[String],
    library: &[LibraryVoice],
    casting: &mut Casting,
) -> Result<(), StepFailure> {
    let narrator = ensure_narrator(ctx, project, library, casting)?;
    let characters: Vec<String> = pending
        .iter()
        .filter(|speaker| speaker.as_str() != NARRATOR_ID)
        .cloned()
        .collect();
    if characters.is_empty() {
        return Ok(());
    }
    ctx.check_cancel()?;
    let genders = ask_genders(ctx, unit, cast, &characters)?;
    let pool = voice_pool(library, &narrator);
    for speaker in &characters {
        let voice = genders
            .get(speaker)
            .and_then(|gender| pick_voice(&pool, &casting.usage(), *gender))
            .map_or_else(
                || narrator.clone(),
                |id| SpeakerVoice {
                    voice: Some(id),
                    speed: SPEED_DEFAULT,
                },
            );
        casting.give(speaker, voice);
    }
    Ok(())
}

fn ensure_narrator(
    ctx: &StepContext,
    project: &ProjectSummary,
    library: &[LibraryVoice],
    casting: &mut Casting,
) -> Result<SpeakerVoice, StepFailure> {
    if has_library_voice(&casting.voices, NARRATOR_ID, library)
        && let Some(voice) = casting.voices.get(NARRATOR_ID)
    {
        return Ok(voice.clone());
    }
    let voice = sibling_narrator(ctx, project, library)
        .or_else(|| default_narrator(library))
        .ok_or_else(|| StepFailure::failed("Thư viện chưa có giọng tiếng Việt nào"))?;
    casting.give(NARRATOR_ID, voice.clone());
    Ok(voice)
}

fn sibling_narrator(
    ctx: &StepContext,
    project: &ProjectSummary,
    library: &[LibraryVoice],
) -> Option<SpeakerVoice> {
    let novel_id = project.novel_id?;
    let projects = ctx.host.projects().ok()?;
    projects
        .list()
        .ok()?
        .into_iter()
        .filter(|sibling| sibling.novel_id == Some(novel_id) && sibling.id != project.id)
        .filter_map(|sibling| projects.project_dir(sibling.id).ok())
        .filter_map(|dir| AudiobookFiles::new(&dir).read_config().ok().flatten())
        .filter_map(|config| config.voices.get(NARRATOR_ID).cloned())
        .find(|voice| {
            voice
                .voice
                .is_some_and(|voice_id| in_library(library, voice_id))
        })
}

fn is_vietnamese(voice: &LibraryVoice) -> bool {
    voice.language.eq_ignore_ascii_case(VIETNAMESE)
}

fn default_narrator(library: &[LibraryVoice]) -> Option<SpeakerVoice> {
    let preferred = library.iter().find(|voice| {
        is_vietnamese(voice)
            && voice.gender == VoiceGender::Female
            && voice.engine_kind == VoiceEngineKind::Local
    });
    preferred
        .or_else(|| library.iter().find(|voice| is_vietnamese(voice)))
        .map(|voice| SpeakerVoice {
            voice: Some(voice.id),
            speed: SPEED_DEFAULT,
        })
}

fn voice_pool<'a>(library: &'a [LibraryVoice], narrator: &SpeakerVoice) -> Vec<&'a LibraryVoice> {
    let vietnamese: Vec<&LibraryVoice> = library
        .iter()
        .filter(|voice| is_vietnamese(voice))
        .collect();
    let engine = library
        .iter()
        .find(|voice| Some(voice.id) == narrator.voice)
        .map(|voice| voice.engine.as_str());
    let same_engine: Vec<&LibraryVoice> = vietnamese
        .iter()
        .copied()
        .filter(|voice| Some(voice.engine.as_str()) == engine)
        .collect();
    if same_engine.is_empty() {
        vietnamese
    } else {
        same_engine
    }
}

fn pick_voice(
    pool: &[&LibraryVoice],
    usage: &BTreeMap<i64, usize>,
    gender: VoiceGender,
) -> Option<i64> {
    pool.iter()
        .filter(|voice| voice.gender == gender)
        .min_by_key(|voice| usage.get(&voice.id).copied().unwrap_or(0))
        .map(|voice| voice.id)
}

fn ask_genders(
    ctx: &StepContext,
    unit: &ScriptUnit,
    cast: &[CastMember],
    speakers: &[String],
) -> Result<BTreeMap<String, VoiceGender>, StepFailure> {
    let prompt = VOICES_PROMPT.replace("{{SPEAKERS}}", &speaker_brief(unit, cast, speakers));
    let reply: GenderReply = ask_json(ctx, PURPOSE, &prompt)?;
    Ok(reply
        .speakers
        .into_iter()
        .filter_map(|speaker| {
            let gender = speaker.gender.as_deref()?.trim().to_lowercase();
            Some((speaker.id, VoiceGender::parse(&gender)?))
        })
        .collect())
}

fn speaker_brief(unit: &ScriptUnit, cast: &[CastMember], speakers: &[String]) -> String {
    speakers
        .iter()
        .map(|speaker| speaker_section(unit, cast, speaker))
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn speaker_section(unit: &ScriptUnit, cast: &[CastMember], speaker: &str) -> String {
    let name = cast
        .iter()
        .find(|member| member.id == speaker)
        .map_or(speaker, |member| member.name.as_str());
    let lines: Vec<String> = blocks_of(unit)
        .iter()
        .filter(|block| block.kind == DIALOGUE_TYPE && block.who == speaker)
        .take(SAMPLE_LINES)
        .map(|block| format!("- {}", block.text))
        .collect();
    format!("### {speaker} — {name}\n{}", lines.join("\n"))
}

fn save_voices(
    ctx: &StepContext,
    voices: BTreeMap<String, SpeakerVoice>,
) -> Result<(), StepFailure> {
    let workspace = AudiobookWorkspace::new(ctx.host.projects().map_err(steps::failure)?);
    let config = AudiobookConfig { voices };
    workspace
        .config_save(ctx.job.project_id, config)
        .map_err(steps::failure)
}

fn voices_output(speakers: &[String], assigned: &BTreeMap<String, i64>) -> StepOutput {
    let summary = if assigned.is_empty() {
        "Giọng đã đủ".to_string()
    } else {
        format!("Gán giọng {} nhân vật", assigned.len())
    };
    StepOutput {
        summary,
        reference: json!({ "assigned": assigned, "speakers": speakers }),
    }
}
