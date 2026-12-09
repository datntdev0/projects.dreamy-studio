export type EncoderMediaKind = 'video' | 'image' | 'audio' | 'title' | 'spectrum';

export type EncoderMediaSource =
  'storyboard' | 'canvas' | 'audiobook' | 'library' | 'import' | 'title' | 'effect';

export type EncoderTrackKind = 'video' | 'audio';

export type EncoderTransition = 'cut' | 'fade' | 'dissolve' | 'wipe';

export type EncoderFit = 'cover' | 'contain';

export type EncoderMotion = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';

export interface EncoderMedia {
  id: string;
  kind: EncoderMediaKind;
  source: EncoderMediaSource;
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
  missing: boolean;
}

/**
 * High-resolution audio envelope of one media file.
 * `rate` is the number of peaks per second of media time (100 = one peak every 10 ms).
 * `peaks` holds one absolute-maximum level per bucket as an integer from 0 to 255, scaled so the
 * loudest bucket of the file is 255. An empty array means the media has no audio.
 */
export interface EncoderWaveform {
  rate: number;
  peaks: number[];
}

export interface EncoderUnit {
  id: string;
  no: number;
  title: string;
  frames: number;
}

export interface EncoderAssembleRequest {
  unitId: string;
  narrationMediaId: string | null;
}

export interface EncoderTrack {
  id: string;
  kind: EncoderTrackKind;
  name: string;
  muted: boolean;
  locked: boolean;
  hidden: boolean;
}

export type EncoderSpectrumDisplay = 'digital' | 'lines' | 'dots';

export type EncoderSpectrumSide = 'a' | 'b' | 'both';

export interface EncoderSpectrum {
  trackId: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  polar: boolean;
  startHz: number;
  endHz: number;
  bands: number;
  maxHeight: number;
  durationMs: number;
  offsetMs: number;
  thickness: number;
  softness: number;
  insideColor: string;
  outsideColor: string;
  blend: boolean;
  hueShift: number;
  dynamicHue: boolean;
  symmetry: boolean;
  display: EncoderSpectrumDisplay;
  side: EncoderSpectrumSide;
  averaging: boolean;
  composite: boolean;
}

export interface EncoderSpectrumFrameRequest {
  mediaId: string | null;
  mediaMs: number;
  gain: number;
  spectrum: EncoderSpectrum;
  width: number;
  height: number;
  referenceHeight: number;
}

export interface EncoderClip {
  id: string;
  trackId: string;
  mediaId: string;
  startMs: number;
  inMs: number;
  durationMs: number;
  volume: number;
  opacity: number;
  scale: number;
  x: number;
  y: number;
  fit: EncoderFit;
  motion: EncoderMotion;
  transition: EncoderTransition;
  transitionMs: number;
  text: string;
  spectrum?: EncoderSpectrum | null;
}

export interface EncoderSequence {
  width: number;
  height: number;
  fps: number;
  sampleRate: number;
}

export interface EncoderTimeline {
  sequence: EncoderSequence;
  media: EncoderMedia[];
  tracks: EncoderTrack[];
  clips: EncoderClip[];
  updatedAt: string;
}

export type EncoderContainer = 'mp4' | 'mov' | 'webm' | 'wav' | 'm4a' | 'mp3';

export type EncoderVideoCodec = 'h264' | 'h265' | 'prores' | 'vp9' | 'none';

export type EncoderAudioCodec = 'aac' | 'opus' | 'pcm' | 'mp3';

export type EncoderRateMode = 'crf' | 'vbr';

export type EncoderRange = 'all' | 'marks';

export type EncoderAcceleration = 'auto' | 'cpu' | 'nvenc' | 'qsv' | 'amf';

export interface EncoderHardware {
  id: Exclude<EncoderAcceleration, 'auto'>;
  label: string;
  codecs: EncoderVideoCodec[];
  available: boolean;
}

export interface EncoderExportSettings {
  presetId: string;
  fileName: string;
  container: EncoderContainer;
  videoCodec: EncoderVideoCodec;
  width: number;
  height: number;
  fps: number;
  rateMode: EncoderRateMode;
  crf: number;
  bitrateKbps: number;
  audioCodec: EncoderAudioCodec;
  audioKbps: number;
  loudness: number;
  range: EncoderRange;
  rangeInMs: number;
  rangeOutMs: number;
  burnSubtitles: boolean;
  sidecarSubtitles: boolean;
  acceleration: EncoderAcceleration;
}

export type EncoderRenderStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface EncoderRender {
  id: number;
  fileName: string;
  presetId: string;
  summary: string;
  status: EncoderRenderStatus;
  progress: number;
  etaSec: number;
  sizeBytes: number;
  durationMs: number;
  createdAt: string;
  error: string | null;
  path: string | null;
  subtitlePath: string | null;
  videoEncoder: string | null;
}
