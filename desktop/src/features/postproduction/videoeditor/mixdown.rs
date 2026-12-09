use crate::features::library::sounds;
use crate::features::library::sounds::DecodedSound;
use crate::features::postproduction::videoeditor::files::EncoderFiles;
use crate::features::postproduction::videoeditor::files::NarrationPaths;
use crate::features::postproduction::videoeditor::models::NarrationMeta;
use crate::features::postproduction::videoeditor::narration::FileStamp;
use crate::features::postproduction::videoeditor::narration::NarrationPlan;
use crate::features::postproduction::videoeditor::narration::NarrationStep;
use crate::features::postproduction::videoeditor::peaks;
use crate::features::production::audiobook::audio::encode_wav;
use crate::features::production::audiobook::files::AudiobookFiles;
use crate::features::production::audiobook::models::AudioRecord;
use crate::features::production::audiobook::subtitles::Cue;
use crate::features::production::audiobook::subtitles::parse_srt;
use crate::features::production::audiobook::subtitles::srt_text;
use crate::features::production::audiobook::voice::voice_error;
use crate::models::error::AppError;
use crate::models::error::AppErrorCode;
use crate::models::error::AppResult;
use crate::models::media::sound::SoundFormat;
use crate::shared::ffmpeg;
use crate::shared::files::remove_if_exists;
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

pub const MIXDOWN_RATE: u32 = 48_000;
const MIXDOWN_CHANNELS: u32 = 2;

pub struct MixdownRequest<'a> {
    pub audiobook: &'a AudiobookFiles,
    pub unit_id: &'a str,
    pub plan: &'a NarrationPlan,
    pub records: &'a BTreeMap<String, AudioRecord>,
    pub vol: f64,
    pub signature: &'a str,
    pub paths: &'a NarrationPaths,
}

struct MixBuffer {
    rate: u32,
    channels: u32,
    samples: Vec<f32>,
    cues: Vec<Cue>,
}

impl MixBuffer {
    fn new(rate: u32, channels: u32) -> Self {
        Self {
            rate,
            channels,
            samples: Vec::new(),
            cues: Vec::new(),
        }
    }

    fn frames(&self) -> u64 {
        (self.samples.len() / self.channels as usize) as u64
    }

    fn seconds(&self) -> f64 {
        self.frames() as f64 / f64::from(self.rate)
    }

    fn push_silence(&mut self, ms: i64) {
        let frames = ms.max(0) as u64 * u64::from(self.rate) / 1000;
        let length = self.samples.len() + frames as usize * self.channels as usize;
        self.samples.resize(length, 0.0);
    }

    fn push_segment(&mut self, sound: DecodedSound, subtitles: Option<&str>, fallback: &str) {
        let offset = self.seconds();
        let converted = fit_channels(&sound.samples, sound.channels, self.channels);
        let converted = resample(&converted, self.channels, sound.sample_rate, self.rate);
        self.samples.extend_from_slice(&converted);
        let span = self.seconds() - offset;
        self.cues
            .extend(segment_cues(subtitles, fallback, offset, span));
    }
}

fn segment_cues(subtitles: Option<&str>, fallback: &str, offset: f64, span: f64) -> Vec<Cue> {
    let parsed = subtitles.map(parse_srt).unwrap_or_default();
    if parsed.is_empty() {
        let text = fallback.trim();
        return if text.is_empty() {
            Vec::new()
        } else {
            vec![Cue {
                start: offset,
                end: offset + span,
                text: text.to_string(),
            }]
        };
    }
    parsed
        .into_iter()
        .map(|cue| Cue {
            start: cue.start + offset,
            end: cue.end + offset,
            text: cue.text,
        })
        .collect()
}

fn fit_channels(samples: &[f32], from: u32, to: u32) -> Vec<f32> {
    let (from, to) = (from.max(1) as usize, to.max(1) as usize);
    if from == to {
        return samples.to_vec();
    }
    let mut fitted = Vec::with_capacity(samples.len() / from * to);
    for frame in samples.chunks_exact(from) {
        if to == 1 {
            fitted.push(frame.iter().sum::<f32>() / from as f32);
        } else {
            fitted.extend((0..to).map(|channel| frame[channel % from]));
        }
    }
    fitted
}

fn resample(samples: &[f32], channels: u32, from: u32, to: u32) -> Vec<f32> {
    if from == to || from == 0 {
        return samples.to_vec();
    }
    let width = channels.max(1) as usize;
    let frames = samples.len() / width;
    let target = (frames as u64 * u64::from(to) / u64::from(from)) as usize;
    let mut resampled = Vec::with_capacity(target * width);
    for index in 0..target {
        let position = index as f64 * f64::from(from) / f64::from(to);
        let low = (position.floor() as usize).min(frames.saturating_sub(1));
        let high = (low + 1).min(frames.saturating_sub(1));
        let weight = (position - low as f64) as f32;
        for channel in 0..width {
            let start = samples[low * width + channel];
            let end = samples[high * width + channel];
            resampled.push(start + (end - start) * weight);
        }
    }
    resampled
}

fn stamp_of(path: &Path) -> Option<FileStamp> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    Some(FileStamp {
        modified_nanos: modified.as_nanos(),
        len: meta.len(),
    })
}

pub fn segment_stamps(
    audiobook: &AudiobookFiles,
    unit_id: &str,
    plan: &NarrationPlan,
) -> Option<Vec<FileStamp>> {
    plan.block_ids()
        .map(|block_id| {
            let path = audiobook.segment_path(unit_id, block_id).ok()?;
            stamp_of(&path)
        })
        .collect()
}

fn decode_segment(
    audiobook: &AudiobookFiles,
    unit_id: &str,
    block_id: &str,
) -> AppResult<DecodedSound> {
    let bytes = fs::read(audiobook.segment_path(unit_id, block_id)?)?;
    sounds::decode_bytes(bytes, SoundFormat::Wav).map_err(voice_error)
}

fn first_block(plan: &NarrationPlan) -> AppResult<&str> {
    plan.block_ids()
        .next()
        .ok_or_else(|| AppError::invalid("narration has no voiced segment"))
}

fn assemble_buffer(request: &MixdownRequest<'_>) -> AppResult<MixBuffer> {
    let first = decode_segment(
        request.audiobook,
        request.unit_id,
        first_block(request.plan)?,
    )?;
    let mut buffer = MixBuffer::new(first.sample_rate, first.channels);
    drop(first);
    for step in &request.plan.steps {
        match step {
            NarrationStep::Silence { ms } => buffer.push_silence(*ms),
            NarrationStep::Segment { block_id, .. } => {
                let sound = decode_segment(request.audiobook, request.unit_id, block_id)?;
                let srt = request
                    .audiobook
                    .segment_srt_path(request.unit_id, block_id)?;
                let subtitles = fs::read_to_string(srt).ok();
                let fallback = request
                    .records
                    .get(block_id)
                    .map_or("", |record| record.text.as_str());
                buffer.push_segment(sound, subtitles.as_deref(), fallback);
            }
        }
    }
    Ok(buffer)
}

fn convert_args() -> Vec<String> {
    vec![
        "-ar".to_string(),
        MIXDOWN_RATE.to_string(),
        "-ac".to_string(),
        MIXDOWN_CHANNELS.to_string(),
    ]
}

fn convert_wav(buffer: &MixBuffer, gain: f32, paths: &NarrationPaths) -> AppResult<()> {
    let scratch = paths.scratch_wav();
    let partial = paths.partial_wav();
    if let Some(parent) = scratch.parent() {
        fs::create_dir_all(parent)?;
    }
    let bytes = encode_wav(&buffer.samples, buffer.rate, buffer.channels, gain);
    let converted = fs::write(&scratch, bytes)
        .map_err(AppError::from)
        .and_then(|()| {
            let args: Vec<OsString> = ffmpeg::wav_args(&scratch, &partial, &convert_args());
            ffmpeg::run(&args).map_err(|detail| AppError::new(AppErrorCode::BackendFailed, detail))
        });
    let _ = remove_if_exists(&scratch);
    if converted.is_err() {
        let _ = remove_if_exists(&partial);
    }
    converted?;
    fs::rename(&partial, &paths.wav)?;
    Ok(())
}

pub fn build_mixdown(
    files: &EncoderFiles,
    request: &MixdownRequest<'_>,
) -> AppResult<NarrationMeta> {
    let buffer = assemble_buffer(request)?;
    let gain = 10_f64.powf(request.vol / 20.0) as f32;
    convert_wav(&buffer, gain, request.paths)?;
    files.write_narration_subtitles(request.paths, &srt_text(&buffer.cues))?;
    let meta = NarrationMeta {
        signature: request.signature.to_string(),
        duration_ms: (buffer.seconds() * 1000.0).round() as i64,
        peaks: peaks::from_samples(&buffer.samples, buffer.channels as usize),
    };
    files.write_narration_meta(request.paths, &meta)?;
    Ok(meta)
}
