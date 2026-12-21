export type ExporterMediaKind = 'video' | 'image' | 'audio' | 'title' | 'spectrum';

export type ExporterMediaSource =
  'storybook' | 'canvas' | 'audiobook' | 'library' | 'import' | 'title' | 'effect';

export type ExporterTrackKind = 'video' | 'audio';

export type ExporterEpisodeMode = 'single' | 'auto' | 'manual';

export type ExporterEpisodeBasis = 'chapter' | 'unit';

export type ExporterTransition = 'cut' | 'fade' | 'dissolve' | 'wipe';

export type ExporterFit = 'cover' | 'contain';

export type ExporterMotion = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';

export interface ExporterMedia {
  id: string;
  kind: ExporterMediaKind;
  source: ExporterMediaSource;
  ref: string;
  name: string;
  group: string;
  unitId: string | null;
  durationMs: number;
  width: number | null;
  height: number | null;
  thumb: string | null;
  url: string | null;
  peaks: number[] | null;
  frames: ExporterFrame[] | null;
  missing: boolean;
  hasAudio: boolean;
}

export interface ExporterFrame {
  startMs: number;
  endMs: number;
  url: string;
}

/**
 * High-resolution audio envelope of one media file.
 * `rate` is the number of peaks per second of media time (100 = one peak every 10 ms).
 * `peaks` holds one absolute-maximum level per bucket as an integer from 0 to 255, scaled so the
 * loudest bucket of the file is 255. An empty array means the media has no audio.
 */
export interface ExporterWaveform {
  rate: number;
  peaks: number[];
}

export interface ExporterSpectrumPayload {
  rate: number;
  bands: number;
  levels: string;
}

export interface ExporterSpectrum {
  rate: number;
  bands: number;
  levels: Uint8Array;
}

export interface ExporterSpectrumStyle {
  trackId: string;
  color: string;
  accent: string;
}

export interface ExporterUnit {
  id: string;
  no: number;
  title: string;
  frames: number;
  chapterFrom?: number | null;
  chapterTo?: number | null;
}

export interface ExporterEpisodePlan {
  mode: ExporterEpisodeMode;
  basis: ExporterEpisodeBasis;
  size: number;
  title: string;
}

export interface ExporterEpisode {
  id: string;
  no: number;
  title: string;
  unitIds: string[];
}

export interface ExporterEpisodeSummary extends ExporterEpisode {
  assembled: boolean;
  durationMs: number;
  updatedAt: string;
}

export interface ExporterEpisodeBook {
  plan: ExporterEpisodePlan;
  episodes: ExporterEpisodeSummary[];
}

export interface ExporterAssembleRequest {
  segments: ExporterAssembleSegment[];
}

export interface ExporterAssembleSegment {
  unitId: string;
  narrationMediaId: string | null;
}

export interface ExporterTrack {
  id: string;
  kind: ExporterTrackKind;
  name: string;
  muted: boolean;
  locked: boolean;
  hidden: boolean;
}

export interface ExporterClip {
  id: string;
  trackId: string;
  mediaId: string;
  startMs: number;
  inMs: number;
  durationMs: number;
  speed: number;
  volume: number;
  opacity: number;
  scale: number;
  x: number;
  y: number;
  fit: ExporterFit;
  motion: ExporterMotion;
  transition: ExporterTransition;
  transitionMs: number;
  text: string;
  spectrum?: ExporterSpectrumStyle;
}

export interface ExporterSequence {
  width: number;
  height: number;
  fps: number;
  sampleRate: number;
}

export interface ExporterTimeline {
  sequence: ExporterSequence;
  media: ExporterMedia[];
  tracks: ExporterTrack[];
  clips: ExporterClip[];
  updatedAt: string;
}

export type ExporterContainer = 'mp4' | 'mov' | 'webm' | 'wav' | 'm4a' | 'mp3';

export type ExporterVideoCodec = 'h264' | 'h265' | 'prores' | 'vp9' | 'none';

export type ExporterAudioCodec = 'aac' | 'opus' | 'pcm' | 'mp3';

export type ExporterRateMode = 'crf' | 'vbr';

export type ExporterRange = 'all' | 'marks';

export type ExporterAcceleration = 'auto' | 'cpu' | 'nvenc' | 'qsv' | 'amf';

export interface ExporterHardware {
  id: Exclude<ExporterAcceleration, 'auto'>;
  label: string;
  codecs: ExporterVideoCodec[];
  available: boolean;
}

export interface ExportSettings {
  presetId: string;
  fileName: string;
  container: ExporterContainer;
  videoCodec: ExporterVideoCodec;
  width: number;
  height: number;
  fps: number;
  rateMode: ExporterRateMode;
  crf: number;
  bitrateKbps: number;
  audioCodec: ExporterAudioCodec;
  audioKbps: number;
  loudness: number;
  range: ExporterRange;
  rangeInMs: number;
  rangeOutMs: number;
  sidecarSubtitles: boolean;
  acceleration: ExporterAcceleration;
  episodeId?: string | null;
}

export type ExporterRenderStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ExporterRender {
  id: number;
  fileName: string;
  presetId: string;
  summary: string;
  status: ExporterRenderStatus;
  progress: number;
  etaSec: number;
  sizeBytes: number;
  durationMs: number;
  createdAt: string;
  error: string | null;
  path: string | null;
  subtitlePath: string | null;
  videoEncoder: string | null;
  episodeId?: string | null;
}

export const MAIN_EPISODE_ID = 'main';

export function timelineEndMs(timeline: Pick<ExporterTimeline, 'clips'>): number {
  let end = 0;
  for (const clip of timeline.clips) {
    end = Math.max(end, clip.startMs + clip.durationMs);
  }
  return end;
}
