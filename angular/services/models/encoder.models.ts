export type EncoderMediaKind = 'video' | 'image' | 'audio' | 'title';

export type EncoderMediaSource = 'storyboard' | 'canvas' | 'audiobook' | 'library' | 'title';

export type EncoderTrackKind = 'video' | 'audio';

export type EncoderTransition = 'cut' | 'fade' | 'dissolve' | 'wipe';

export type EncoderMotion = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';

export interface EncoderMedia {
  id: string;
  kind: EncoderMediaKind;
  source: EncoderMediaSource;
  name: string;
  group: string;
  durationMs: number;
  thumb: string | null;
  peaks: number[] | null;
}

export interface EncoderTrack {
  id: string;
  kind: EncoderTrackKind;
  name: string;
  muted: boolean;
  locked: boolean;
  hidden: boolean;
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
  motion: EncoderMotion;
  transition: EncoderTransition;
  transitionMs: number;
  text: string;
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

export type EncoderContainer = 'mp4' | 'mov' | 'webm' | 'wav';

export type EncoderVideoCodec = 'h264' | 'h265' | 'prores' | 'vp9' | 'none';

export type EncoderAudioCodec = 'aac' | 'opus' | 'pcm';

export type EncoderRateMode = 'crf' | 'vbr';

export type EncoderRange = 'all' | 'marks';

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
}
