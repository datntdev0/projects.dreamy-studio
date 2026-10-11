import { EncoderAudioCodec, EncoderContainer } from '@services/models/encoder.models';
import { EncoderHardware } from '@services/models/encoder.models';
import { EncoderExportSettings } from '@services/models/encoder.models';
import { EncoderRange, EncoderRenderStatus } from '@services/models/encoder.models';
import { EncoderMedia, EncoderMediaKind, EncoderTimeline } from '@services/models/encoder.models';
import { EncoderTrack } from '@services/models/encoder.models';
import { EncoderVideoCodec } from '@services/models/encoder.models';
import { LanguageKey } from '@shared/language/language.models';

import { EncoderOption, EncoderPreset, EncoderView } from './encoder.models';
import { timelineDuration } from './encoder.rules';

const BITS_PER_BYTE = 8;
const KILO = 1000;
const SECOND = 1000;
const PRORES_KBPS = 147000;
const CRF_BASE_KBPS = 9000;
const STILL_BITRATE_SHARE = 0.3;
const GPU_ORDER: EncoderHardware['id'][] = ['nvenc', 'qsv', 'amf'];
const CRF_REFERENCE = 20;
const CRF_HALVING = 6;
const REFERENCE_PIXELS = 1920 * 1080;
const PCM_SAMPLE_RATE = 48000;
const PCM_CHANNELS = 2;
const PCM_BITS = 24;
const PCM_KBPS = (PCM_SAMPLE_RATE * PCM_CHANNELS * PCM_BITS) / KILO;
const PREMIERE_ICON = 'layers';

export const PREMIERE_PRESET_ID = 'premiere-xml';

const CONTAINER_AUDIO: Partial<Record<EncoderContainer, Partial<EncoderExportSettings>>> = {
  wav: { audioCodec: 'pcm', audioKbps: PCM_KBPS },
  m4a: { audioCodec: 'aac', audioKbps: 192 },
  mp3: { audioCodec: 'mp3', audioKbps: 192 },
};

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
      container: 'm4a',
      videoCodec: 'none',
      audioCodec: 'aac',
      audioKbps: 192,
      loudness: -16,
      sidecarSubtitles: true,
    },
  },
];

export const CONTAINERS: EncoderOption<EncoderContainer>[] = [
  { value: 'mp4', label: 'MP4' },
  { value: 'mov', label: 'QuickTime MOV' },
  { value: 'webm', label: 'WebM' },
  { value: 'wav', label: 'WAV' },
  { value: 'm4a', label: 'M4A (AAC)' },
  { value: 'mp3', label: 'MP3' },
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
  { value: 'mp3', label: 'MP3' },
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

export function renderIcon(presetId: string): string {
  return presetId === PREMIERE_PRESET_ID ? PREMIERE_ICON : presetById(presetId).icon;
}

export function rangeSettings(
  timeline: EncoderTimeline,
  view: EncoderView,
  range: EncoderRange,
): Pick<EncoderExportSettings, 'range' | 'rangeInMs' | 'rangeOutMs'> {
  return {
    range,
    rangeInMs: view.markInMs ?? 0,
    rangeOutMs: view.markOutMs ?? timelineDuration(timeline),
  };
}

function baseSettings(
  timeline: EncoderTimeline,
  view: EncoderView,
  name: string,
): EncoderExportSettings {
  const marked = view.markInMs !== null || view.markOutMs !== null;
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
    ...rangeSettings(timeline, view, marked ? 'marks' : 'all'),
    burnSubtitles: false,
    sidecarSubtitles: true,
    acceleration: 'auto',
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

export function isAudioContainer(container: EncoderContainer): boolean {
  return container in CONTAINER_AUDIO;
}

export function containerPatch(
  settings: EncoderExportSettings,
  container: EncoderContainer,
): Partial<EncoderExportSettings> {
  const audio = CONTAINER_AUDIO[container];
  if (audio) {
    return { container, videoCodec: 'none', ...audio };
  }
  const videoCodec = settings.videoCodec === 'none' ? 'h264' : settings.videoCodec;
  const leaving: Partial<EncoderExportSettings> = isAudioContainer(settings.container)
    ? { audioCodec: 'aac', audioKbps: 320 }
    : {};
  return { container, videoCodec, ...leaving };
}

export function hasVideo(settings: EncoderExportSettings): boolean {
  return settings.videoCodec !== 'none' && !isAudioContainer(settings.container);
}

export function rangeDuration(settings: EncoderExportSettings, timeline: EncoderTimeline): number {
  if (settings.range === 'marks') {
    return Math.max(0, settings.rangeOutMs - settings.rangeInMs);
  }
  return timelineDuration(timeline);
}

function videoKbps(settings: EncoderExportSettings, motionShare: number): number {
  if (!hasVideo(settings)) {
    return 0;
  }
  if (settings.rateMode === 'vbr') {
    return settings.bitrateKbps;
  }
  const pixels = (settings.width * settings.height) / REFERENCE_PIXELS;
  const codecGain = settings.videoCodec === 'h265' || settings.videoCodec === 'vp9' ? 0.6 : 1;
  const content = STILL_BITRATE_SHARE + (1 - STILL_BITRATE_SHARE) * motionShare;
  return (
    CRF_BASE_KBPS *
    pixels *
    codecGain *
    content *
    Math.pow(2, (CRF_REFERENCE - settings.crf) / CRF_HALVING)
  );
}

const PICTURE_KINDS: EncoderMediaKind[] = ['video', 'image'];

export function motionShare(timeline: EncoderTimeline): number {
  const mediaKinds = new Map(timeline.media.map(kindEntry));
  const tracks = new Set(timeline.tracks.filter(isVideoTrack).map(trackIdOf));
  let moving = 0;
  let total = 0;
  for (const clip of timeline.clips) {
    const kind = mediaKinds.get(clip.mediaId);
    if (!tracks.has(clip.trackId) || !kind || !PICTURE_KINDS.includes(kind)) {
      continue;
    }
    total += clip.durationMs;
    moving += kind === 'image' ? 0 : clip.durationMs;
  }
  return total > 0 ? moving / total : 1;
}

function kindEntry(media: EncoderMedia): [string, EncoderMediaKind] {
  return [media.id, media.kind];
}

function isVideoTrack(track: EncoderTrack): boolean {
  return track.kind === 'video';
}

function trackIdOf(track: EncoderTrack): string {
  return track.id;
}

function audioKbps(settings: EncoderExportSettings): number {
  return settings.audioCodec === 'pcm' ? PCM_KBPS : settings.audioKbps;
}

export function estimateBytes(
  settings: EncoderExportSettings,
  durationMs: number,
  motion: number,
): number {
  const kbps = videoKbps(settings, motion) + audioKbps(settings);
  return Math.round(((kbps * KILO) / BITS_PER_BYTE) * (durationMs / SECOND));
}

export function extensionOf(settings: EncoderExportSettings): string {
  return settings.container;
}

function audioSummary(settings: EncoderExportSettings): string {
  if (settings.audioCodec === 'pcm') {
    return `PCM ${PCM_BITS}-bit`;
  }
  return `${settings.audioCodec.toUpperCase()} ${settings.audioKbps}k`;
}

export function settingsSummary(settings: EncoderExportSettings): string {
  const audio = audioSummary(settings);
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

export function supportsHardware(codec: EncoderVideoCodec): boolean {
  return codec === 'h264' || codec === 'h265';
}

export function hardwareFor(
  hardware: EncoderHardware[],
  id: EncoderHardware['id'],
): EncoderHardware | undefined {
  return hardware.find(matchesId.bind(null, id));
}

function matchesId(id: EncoderHardware['id'], item: EncoderHardware): boolean {
  return item.id === id;
}

export function canEncodeWith(
  hardware: EncoderHardware[],
  codec: EncoderVideoCodec,
  id: EncoderHardware['id'],
): boolean {
  const item = hardwareFor(hardware, id);
  return id === 'cpu' || (!!item && item.available && item.codecs.includes(codec));
}

export function resolveAuto(
  hardware: EncoderHardware[],
  codec: EncoderVideoCodec,
): EncoderHardware['id'] {
  if (!supportsHardware(codec)) {
    return 'cpu';
  }
  return GPU_ORDER.find(canEncodeWith.bind(null, hardware, codec)) ?? 'cpu';
}

export function normalizeAcceleration(
  settings: EncoderExportSettings,
  hardware: EncoderHardware[],
): EncoderExportSettings {
  const wanted = settings.acceleration;
  const codec = settings.videoCodec;
  if (wanted === 'auto' || hardware.length === 0 || !supportsHardware(codec)) {
    return settings;
  }
  return canEncodeWith(hardware, codec, wanted) ? settings : { ...settings, acceleration: 'auto' };
}

export interface EncoderBadge {
  label: string;
  tone: string;
}

const ENCODER_BADGES: [string, string][] = [
  ['nvenc', 'NVENC'],
  ['qsv', 'QSV'],
  ['amf', 'AMF'],
];

export function encoderBadge(videoEncoder: string | null): EncoderBadge | null {
  if (!videoEncoder) {
    return null;
  }
  const hardware = ENCODER_BADGES.find(encoderMatches.bind(null, videoEncoder));
  return hardware ? { label: hardware[1], tone: 'badge-info' } : { label: 'CPU', tone: '' };
}

function encoderMatches(videoEncoder: string, entry: [string, string]): boolean {
  return videoEncoder.includes(entry[0]);
}
