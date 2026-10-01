import { EncoderAudioCodec, EncoderContainer } from '@services/models/encoder.models';
import { EncoderExportSettings } from '@services/models/encoder.models';
import { EncoderRenderStatus, EncoderTimeline } from '@services/models/encoder.models';
import { EncoderVideoCodec } from '@services/models/encoder.models';
import { LanguageKey } from '@shared/language/language.models';

import { EncoderOption, EncoderPreset, EncoderView } from './encoder.models';
import { timelineDuration } from './encoder.rules';

const BITS_PER_BYTE = 8;
const KILO = 1000;
const SECOND = 1000;
const PRORES_KBPS = 147000;
const CRF_BASE_KBPS = 9000;
const CRF_REFERENCE = 20;
const CRF_HALVING = 6;
const REFERENCE_PIXELS = 1920 * 1080;
const PCM_KBPS = 1536;

export const EXPORT_PRESETS: EncoderPreset[] = [
  {
    id: 'youtube-1080',
    icon: 'play-box',
    labelKey: 'encoder.preset.youtube',
    hintKey: 'encoder.preset.youtube.hint',
    settings: {
      container: 'mp4',
      videoCodec: 'h264',
      width: 1920,
      height: 1080,
      rateMode: 'crf',
      crf: 18,
      audioCodec: 'aac',
      audioKbps: 320,
      loudness: -14,
    },
  },
  {
    id: 'shorts-vertical',
    icon: 'ratio-9-16',
    labelKey: 'encoder.preset.shorts',
    hintKey: 'encoder.preset.shorts.hint',
    settings: {
      container: 'mp4',
      videoCodec: 'h264',
      width: 1080,
      height: 1920,
      rateMode: 'vbr',
      bitrateKbps: 12000,
      audioCodec: 'aac',
      audioKbps: 256,
      loudness: -14,
    },
  },
  {
    id: 'web-hevc',
    icon: 'globe',
    labelKey: 'encoder.preset.hevc',
    hintKey: 'encoder.preset.hevc.hint',
    settings: {
      container: 'mp4',
      videoCodec: 'h265',
      width: 1920,
      height: 1080,
      rateMode: 'crf',
      crf: 24,
      audioCodec: 'aac',
      audioKbps: 192,
      loudness: -16,
    },
  },
  {
    id: 'master-prores',
    icon: 'archive',
    labelKey: 'encoder.preset.master',
    hintKey: 'encoder.preset.master.hint',
    settings: {
      container: 'mov',
      videoCodec: 'prores',
      width: 1920,
      height: 1080,
      rateMode: 'vbr',
      bitrateKbps: PRORES_KBPS,
      audioCodec: 'pcm',
      audioKbps: PCM_KBPS,
      loudness: -23,
    },
  },
  {
    id: 'audio-only',
    icon: 'music',
    labelKey: 'encoder.preset.audio',
    hintKey: 'encoder.preset.audio.hint',
    settings: {
      container: 'wav',
      videoCodec: 'none',
      audioCodec: 'pcm',
      audioKbps: PCM_KBPS,
      loudness: -16,
    },
  },
];

export const CONTAINERS: EncoderOption<EncoderContainer>[] = [
  { value: 'mp4', label: 'MP4' },
  { value: 'mov', label: 'QuickTime MOV' },
  { value: 'webm', label: 'WebM' },
  { value: 'wav', label: 'WAV' },
];

export const VIDEO_CODECS: EncoderOption<EncoderVideoCodec>[] = [
  { value: 'h264', label: 'H.264 / AVC' },
  { value: 'h265', label: 'H.265 / HEVC' },
  { value: 'prores', label: 'Apple ProRes 422' },
  { value: 'vp9', label: 'VP9' },
  { value: 'none', label: '—' },
];

export const AUDIO_CODECS: EncoderOption<EncoderAudioCodec>[] = [
  { value: 'aac', label: 'AAC' },
  { value: 'opus', label: 'Opus' },
  { value: 'pcm', label: 'PCM 24-bit' },
];

export const RESOLUTIONS: EncoderOption<string>[] = [
  { value: '3840x2160', label: '3840 × 2160 · 4K' },
  { value: '2560x1440', label: '2560 × 1440 · QHD' },
  { value: '1920x1080', label: '1920 × 1080 · FHD' },
  { value: '1280x720', label: '1280 × 720 · HD' },
  { value: '1080x1920', label: '1080 × 1920 · 9:16' },
  { value: '1080x1080', label: '1080 × 1080 · 1:1' },
];

export const FRAME_RATES: EncoderOption<number>[] = [
  { value: 23.976, label: '23.976' },
  { value: 24, label: '24' },
  { value: 25, label: '25' },
  { value: 30, label: '30' },
  { value: 60, label: '60' },
];

export const AUDIO_BITRATES: number[] = [128, 192, 256, 320];

export const LOUDNESS_TARGETS: number[] = [-14, -16, -23];

const STATUS_TONES: Record<EncoderRenderStatus, string> = {
  queued: '',
  running: 'badge-running',
  done: 'badge-success',
  failed: 'badge-danger',
  cancelled: 'badge-warning',
};

export function statusTone(status: EncoderRenderStatus): string {
  return STATUS_TONES[status];
}

export function statusKey(status: EncoderRenderStatus): LanguageKey {
  return `encoder.render.status.${status}` as LanguageKey;
}

export function presetById(id: string): EncoderPreset {
  for (const preset of EXPORT_PRESETS) {
    if (preset.id === id) {
      return preset;
    }
  }
  return EXPORT_PRESETS[0];
}

function baseSettings(
  timeline: EncoderTimeline,
  view: EncoderView,
  name: string,
): EncoderExportSettings {
  const duration = timelineDuration(timeline);
  const marked = view.markInMs !== null && view.markOutMs !== null;
  return {
    presetId: EXPORT_PRESETS[0].id,
    fileName: name,
    container: 'mp4',
    videoCodec: 'h264',
    width: timeline.sequence.width,
    height: timeline.sequence.height,
    fps: timeline.sequence.fps,
    rateMode: 'crf',
    crf: CRF_REFERENCE,
    bitrateKbps: 12000,
    audioCodec: 'aac',
    audioKbps: 320,
    loudness: -14,
    range: marked ? 'marks' : 'all',
    rangeInMs: view.markInMs ?? 0,
    rangeOutMs: view.markOutMs ?? duration,
    burnSubtitles: false,
    sidecarSubtitles: true,
  };
}

export function exportDefaults(
  timeline: EncoderTimeline,
  view: EncoderView,
  name: string,
): EncoderExportSettings {
  return withPreset(baseSettings(timeline, view, name), EXPORT_PRESETS[0].id);
}

export function withPreset(
  settings: EncoderExportSettings,
  presetId: string,
): EncoderExportSettings {
  return { ...settings, ...presetById(presetId).settings, presetId };
}

export function hasVideo(settings: EncoderExportSettings): boolean {
  return settings.videoCodec !== 'none' && settings.container !== 'wav';
}

export function rangeDuration(settings: EncoderExportSettings, timeline: EncoderTimeline): number {
  if (settings.range === 'marks') {
    return Math.max(0, settings.rangeOutMs - settings.rangeInMs);
  }
  return timelineDuration(timeline);
}

function videoKbps(settings: EncoderExportSettings): number {
  if (!hasVideo(settings)) {
    return 0;
  }
  if (settings.rateMode === 'vbr') {
    return settings.bitrateKbps;
  }
  const pixels = (settings.width * settings.height) / REFERENCE_PIXELS;
  const codecGain = settings.videoCodec === 'h265' || settings.videoCodec === 'vp9' ? 0.6 : 1;
  return (
    CRF_BASE_KBPS * pixels * codecGain * Math.pow(2, (CRF_REFERENCE - settings.crf) / CRF_HALVING)
  );
}

export function estimateBytes(settings: EncoderExportSettings, durationMs: number): number {
  const kbps = videoKbps(settings) + settings.audioKbps;
  return Math.round(((kbps * KILO) / BITS_PER_BYTE) * (durationMs / SECOND));
}

export function extensionOf(settings: EncoderExportSettings): string {
  return settings.container;
}

export function settingsSummary(settings: EncoderExportSettings): string {
  const audio = `${settings.audioCodec.toUpperCase()} ${settings.audioKbps}k`;
  if (!hasVideo(settings)) {
    return audio;
  }
  const video = VIDEO_CODECS.find(hasValue.bind(null, settings.videoCodec))?.label ?? '';
  return `${video} · ${settings.width}×${settings.height} · ${settings.fps}fps · ${audio}`;
}

function hasValue<T>(value: T, option: EncoderOption<string | number>): boolean {
  return option.value === value;
}

export function parseResolution(value: string): { width: number; height: number } {
  const [width, height] = value.split('x').map(Number);
  return { width, height };
}
