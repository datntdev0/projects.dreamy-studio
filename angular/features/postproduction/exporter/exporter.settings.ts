import { PickerOption } from '@components/picker';
import { ExporterFormat, ExporterHardware } from '@services/models/exporter.models';
import { ExporterMedia, ExporterMediaKind } from '@services/models/exporter.models';
import { ExporterRange, ExporterTimeline, ExporterTrack } from '@services/models/exporter.models';
import { ExporterVideoCodec, ExportSettings } from '@services/models/exporter.models';

import { ExporterFormatOption, ExporterOption, ExporterView } from './exporter.models';
import { timelineDuration } from './exporter.rules';

const BITS_PER_BYTE = 8;
const KILO = 1000;
const SECOND = 1000;
const CRF_BASE_KBPS = 9000;
const STILL_BITRATE_SHARE = 0.3;
const GPU_ORDER: ExporterHardware['id'][] = ['nvenc', 'qsv', 'amf'];
const CRF_DEFAULT = 18;
const CRF_REFERENCE = 20;
const CRF_HALVING = 6;
const REFERENCE_FPS = 24;
const REFERENCE_PIXELS = 1920 * 1080;

export const EXPORT_FORMATS: ExporterFormatOption[] = [
  {
    value: 'video',
    icon: 'film',
    labelKey: 'exporter.format.video',
    hintKey: 'exporter.format.video.hint',
    settings: { container: 'mp4', videoCodec: 'h264', audioKbps: 320, loudness: -14 },
  },
  {
    value: 'audio',
    icon: 'music',
    labelKey: 'exporter.format.audio',
    hintKey: 'exporter.format.audio.hint',
    settings: { container: 'm4a', videoCodec: 'none', audioKbps: 192, loudness: -16 },
  },
  {
    value: 'raw',
    icon: 'folder',
    labelKey: 'exporter.format.raw',
    hintKey: 'exporter.format.raw.hint',
    settings: { videoCodec: 'none', range: 'all', rangeInMs: 0, rangeOutMs: 0 },
  },
];

export const RESOLUTIONS: ExporterOption<string>[] = [
  { value: '3840x2160', label: '3840 × 2160 · 4K' },
  { value: '2560x1440', label: '2560 × 1440 · QHD' },
  { value: '1920x1080', label: '1920 × 1080 · FHD' },
  { value: '1280x720', label: '1280 × 720 · HD' },
  { value: '1080x1920', label: '1080 × 1920 · 9:16' },
  { value: '1080x1080', label: '1080 × 1080 · 1:1' },
];

export const FRAME_RATES: ExporterOption<number>[] = [
  { value: 23.976, label: '23.976' },
  { value: 24, label: '24' },
  { value: 25, label: '25' },
  { value: 30, label: '30' },
  { value: 60, label: '60' },
];

function pickerOptionOf(option: ExporterOption<string | number>): PickerOption {
  return { value: String(option.value), label: option.label };
}

export function pickerOptionsOf(options: ExporterOption<string | number>[]): PickerOption[] {
  return options.map(pickerOptionOf);
}

export function formatOption(format: ExporterFormat): ExporterFormatOption {
  return EXPORT_FORMATS.find(hasValue.bind(null, format)) ?? EXPORT_FORMATS[0];
}

export function rangeSettings(
  timeline: ExporterTimeline,
  view: ExporterView,
  range: ExporterRange,
): Pick<ExportSettings, 'range' | 'rangeInMs' | 'rangeOutMs'> {
  return {
    range,
    rangeInMs: view.markInMs ?? 0,
    rangeOutMs: view.markOutMs ?? timelineDuration(timeline),
  };
}

export function exportDefaults(
  timeline: ExporterTimeline,
  view: ExporterView,
  name: string,
): ExportSettings {
  const marked = view.markInMs !== null || view.markOutMs !== null;
  return {
    format: 'video',
    fileName: name,
    container: 'mp4',
    videoCodec: 'h264',
    width: timeline.sequence.width,
    height: timeline.sequence.height,
    fps: timeline.sequence.fps,
    rateMode: 'crf',
    crf: CRF_DEFAULT,
    bitrateKbps: 0,
    audioCodec: 'aac',
    audioKbps: 320,
    loudness: -14,
    ...rangeSettings(timeline, view, marked ? 'marks' : 'all'),
    sidecarSubtitles: true,
    acceleration: 'auto',
  };
}

export function withFormat(settings: ExportSettings, format: ExporterFormat): ExportSettings {
  return { ...settings, ...formatOption(format).settings, format };
}

export function rangeDuration(settings: ExportSettings, timeline: ExporterTimeline): number {
  if (settings.range === 'marks') {
    return Math.max(0, settings.rangeOutMs - settings.rangeInMs);
  }
  return timelineDuration(timeline);
}

function videoKbps(settings: ExportSettings, motionShare: number): number {
  if (settings.format !== 'video') {
    return 0;
  }
  const pixels = (settings.width * settings.height) / REFERENCE_PIXELS;
  const content = STILL_BITRATE_SHARE + (1 - STILL_BITRATE_SHARE) * motionShare;
  const quality = Math.pow(2, (CRF_REFERENCE - settings.crf) / CRF_HALVING);
  const cadence = Math.sqrt(settings.fps / REFERENCE_FPS);
  return CRF_BASE_KBPS * pixels * content * quality * cadence;
}

const PICTURE_KINDS: ExporterMediaKind[] = ['video', 'image'];

export function motionShare(timeline: ExporterTimeline): number {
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

function kindEntry(media: ExporterMedia): [string, ExporterMediaKind] {
  return [media.id, media.kind];
}

function isVideoTrack(track: ExporterTrack): boolean {
  return track.kind === 'video';
}

function trackIdOf(track: ExporterTrack): string {
  return track.id;
}

export function estimateBytes(
  settings: ExportSettings,
  durationMs: number,
  motion: number,
): number {
  const kbps = videoKbps(settings, motion) + settings.audioKbps;
  return Math.round(((kbps * KILO) / BITS_PER_BYTE) * (durationMs / SECOND));
}

export function outputName(settings: ExportSettings, name: string): string {
  return settings.format === 'raw' ? `${name}/` : `${name}.${settings.container}`;
}

function hasValue<T>(value: T, option: { value: T }): boolean {
  return option.value === value;
}

export function parseResolution(value: string): { width: number; height: number } {
  const [width, height] = value.split('x').map(Number);
  return { width, height };
}

export function supportsHardware(codec: ExporterVideoCodec): boolean {
  return codec === 'h264' || codec === 'h265';
}

export function hardwareFor(
  hardware: ExporterHardware[],
  id: ExporterHardware['id'],
): ExporterHardware | undefined {
  return hardware.find(matchesId.bind(null, id));
}

function matchesId(id: ExporterHardware['id'], item: ExporterHardware): boolean {
  return item.id === id;
}

export function canEncodeWith(
  hardware: ExporterHardware[],
  codec: ExporterVideoCodec,
  id: ExporterHardware['id'],
): boolean {
  const item = hardwareFor(hardware, id);
  return id === 'cpu' || (!!item && item.available && item.codecs.includes(codec));
}

export function resolveAuto(
  hardware: ExporterHardware[],
  codec: ExporterVideoCodec,
): ExporterHardware['id'] {
  if (!supportsHardware(codec)) {
    return 'cpu';
  }
  return GPU_ORDER.find(canEncodeWith.bind(null, hardware, codec)) ?? 'cpu';
}

export function normalizeAcceleration(
  settings: ExportSettings,
  hardware: ExporterHardware[],
): ExportSettings {
  const wanted = settings.acceleration;
  const codec = settings.videoCodec;
  if (wanted === 'auto' || hardware.length === 0 || !supportsHardware(codec)) {
    return settings;
  }
  return canEncodeWith(hardware, codec, wanted) ? settings : { ...settings, acceleration: 'auto' };
}
