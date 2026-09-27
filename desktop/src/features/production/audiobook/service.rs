use crate::features::novel::files::write_atomic;
use crate::features::production::audiobook::audio::Clip;
use crate::features::production::audiobook::audio::render_clip;
use crate::features::production::audiobook::audio::require_speed;
use crate::features::production::audiobook::files::AudiobookFiles;
use crate::features::production::audiobook::models::AudioRecord;
use crate::features::production::audiobook::models::Audiobook;
use crate::features::production::audiobook::models::AudiobookConfig;
use crate::features::production::audiobook::models::MixSettings;
use crate::features::production::audiobook::models::SegmentRequest;
use crate::features::production::audiobook::models::UnitAudio;
use crate::features::production::audiobook::subtitles::rescale_srt;
use crate::features::production::audiobook::voice::SegmentVoice;
use crate::features::project::service::ProjectWorkspace;
use crate::features::workspace::repository::format_timestamp;
use crate::models::error::AppError;
use crate::models::error::AppResult;
use crate::shared::files::read_if_exists;
use crate::shared::files::remove_if_exists;
use chrono::Utc;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering;

#[derive(Debug, Clone)]
pub struct AudiobookWorkspace {
    projects: ProjectWorkspace,
}

impl AudiobookWorkspace {
    pub fn new(projects: ProjectWorkspace) -> Self {
        Self { projects }
    }

    pub fn dir(&self) -> &Path {
        self.projects.dir()
    }

    pub fn get(&self, project_id: i64) -> AppResult<Option<Audiobook>> {
        self.with_files(project_id, |files| files.read_book())
    }

    pub fn unit_get(&self, project_id: i64, unit_id: &str) -> AppResult<UnitAudio> {
        self.with_files(project_id, |files| Ok(files.read_unit(unit_id)?.into()))
    }

    pub fn config_save(&self, project_id: i64, config: AudiobookConfig) -> AppResult<()> {
        self.with_files(project_id, |files| {
            files
                .update_config(|stored| stored.voices = config.voices)
                .map(drop)
        })
    }

    pub fn mix_save(&self, project_id: i64, mix: MixSettings) -> AppResult<MixSettings> {
        let mix = mix.clamped();
        self.with_files(project_id, |files| {
            files.update_config(|stored| stored.mix = mix)?;
            Ok(mix)
        })
    }

    pub fn segment_audio(
        &self,
        project_id: i64,
        unit_id: &str,
        block_id: &str,
    ) -> AppResult<Vec<u8>> {
        self.with_files(project_id, |files| {
            read_if_exists(&files.segment_path(unit_id, block_id)?)?
                .ok_or_else(|| missing_record(block_id))
        })
    }

    pub fn generate(
        &self,
        project_id: i64,
        unit_id: &str,
        block_id: &str,
        request: &SegmentRequest,
        voice: &dyn SegmentVoice,
    ) -> AppResult<AudioRecord> {
        let never = AtomicBool::new(false);
        self.generate_unless(project_id, unit_id, block_id, request, voice, &never)?
            .ok_or_else(|| AppError::invalid("segment generation was cancelled"))
    }

    pub fn generate_unless(
        &self,
        project_id: i64,
        unit_id: &str,
        block_id: &str,
        request: &SegmentRequest,
        voice: &dyn SegmentVoice,
        cancel: &AtomicBool,
    ) -> AppResult<Option<AudioRecord>> {
        let text = spoken_text(&request.text)?;
        require_speed(request.speed)?;
        let (target, scratch, mix) = self.with_files(project_id, |files| {
            Ok((
                files.segment_path(unit_id, block_id)?,
                files.audio_dir(unit_id)?,
                files.mix()?,
            ))
        })?;
        let speech = voice.speak(request.voice, &text, mix.sentence_pause_ms())?;
        let (clip, dur) = render_clip(&speech.wav, request.speed, &scratch)?;
        let subtitles = speech
            .subtitles
            .as_deref()
            .and_then(|srt| rescale_srt(srt, request.speed));
        if cancel.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let record = AudioRecord {
            text: request.text.clone(),
            speaker: request.speaker.clone(),
            voice: Some(request.voice),
            speed: request.speed,
            paren: request.paren.clone(),
            dur,
            at: format_timestamp(Utc::now()),
            source: speech.source.unwrap_or_default(),
        };
        self.with_files(project_id, |files| {
            let srt_target = files.segment_srt_path(unit_id, block_id)?;
            persist_segment(clip, &target, &srt_target, subtitles.as_deref())?;
            let mut unit = files.read_unit(unit_id)?;
            unit.audio.insert(block_id.to_string(), record.clone());
            files.write_unit(unit_id, &unit)?;
            Ok(Some(record))
        })
    }

    pub fn preview(
        &self,
        project_id: i64,
        voice_id: i64,
        speed: f64,
        text: &str,
        voice: &dyn SegmentVoice,
    ) -> AppResult<Vec<u8>> {
        let text = spoken_text(text)?;
        require_speed(speed)?;
        let (scratch, mix) =
            self.with_files(project_id, |files| Ok((files.scratch_dir(), files.mix()?)))?;
        let speech = voice.speak(voice_id, &text, mix.sentence_pause_ms())?;
        let (clip, _) = render_clip(&speech.wav, speed, &scratch)?;
        clip.read()
    }

    fn with_files<T>(
        &self,
        project_id: i64,
        job: impl FnOnce(&AudiobookFiles) -> AppResult<T>,
    ) -> AppResult<T> {
        self.projects
            .with_project(project_id, |_, dir| job(&AudiobookFiles::new(dir)))
    }
}

fn persist_segment(
    clip: Clip,
    wav_target: &Path,
    srt_target: &Path,
    subtitles: Option<&str>,
) -> AppResult<()> {
    clip.persist(wav_target)?;
    match subtitles {
        Some(text) => write_atomic(srt_target, text.as_bytes())?,
        None => remove_if_exists(srt_target)?,
    }
    Ok(())
}

fn spoken_text(text: &str) -> AppResult<String> {
    let text = text.trim();
    if text.is_empty() {
        return Err(AppError::invalid("text must not be empty"));
    }
    Ok(text.to_string())
}

fn missing_record(block_id: &str) -> AppError {
    AppError::not_found(format!("segment {block_id} has no audio"))
}
