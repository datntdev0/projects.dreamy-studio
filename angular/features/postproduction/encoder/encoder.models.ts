import { EncoderClip, EncoderExportSettings, EncoderMedia } from '@services/models/encoder.models';
import { EncoderFit, EncoderMediaKind, EncoderMediaSource } from '@services/models/encoder.models';
import { EncoderSpectrum, EncoderSpectrumFrameRequest } from '@services/models/encoder.models';
import { EncoderTrack } from '@services/models/encoder.models';
import { LanguageKey } from '@shared/language/language.models';

export type EncoderTool = 'select' | 'razor';

export type EncoderBinFilter = 'all' | EncoderMediaKind;

export type EncoderClipEdge = 'move' | 'start' | 'end';

export interface EncoderView {
  selectedClipId: string | null;
  playheadMs: number;
  pxPerSec: number;
  playing: boolean;
  snapping: boolean;
  tool: EncoderTool;
  binFilter: EncoderBinFilter;
  binQuery: string;
  binCollapsed: EncoderMediaSource[];
  markInMs: number | null;
  markOutMs: number | null;
}

export interface EncoderViewport {
  left: number;
  right: number;
}

export interface EncoderSpan {
  offset: number;
  width: number;
}

export interface EncoderClipBox {
  clip: EncoderClip;
  media: EncoderMedia;
  left: number;
  width: number;
  selected: boolean;
  thumb: string | null;
  wave: string | null;
  waveBox: string;
  fadeWidth: number;
  label: string;
}

export interface EncoderTrackRow {
  track: EncoderTrack;
  code: string;
  boxes: EncoderClipBox[];
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export interface EncoderRulerTick {
  left: number;
  label: string | null;
}

export interface EncoderBinSection {
  label: string | null;
  items: EncoderMedia[];
}

export interface EncoderBinGroup {
  source: EncoderMediaSource;
  labelKey: LanguageKey;
  items: EncoderMedia[];
  sections: EncoderBinSection[];
  collapsed: boolean;
}

export interface EncoderMonitorVideo {
  url: string;
  mediaMs: number;
  volume: number;
}

export interface EncoderNarrationGroup {
  label: string;
  items: EncoderMedia[];
}

export interface EncoderRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface EncoderPoint {
  x: number;
  y: number;
}

export interface EncoderStageSize {
  width: number;
  height: number;
}

export type EncoderCorner = 'nw' | 'ne' | 'sw' | 'se';

export type EncoderTransformMode = 'move' | 'resize';

export interface EncoderTransformDrag {
  mode: EncoderTransformMode;
  origin: EncoderClip;
  picture: EncoderRect;
  start: EncoderPoint;
}

export interface EncoderTransformPatch {
  x: number;
  y: number;
  scale: number;
}

export interface EncoderMonitorLayer {
  clipId: string;
  order: number;
  name: string;
  kind: EncoderMediaKind;
  fit: EncoderFit;
  source: string | null;
  video: EncoderMonitorVideo | null;
  bound: EncoderRect;
  picture: EncoderRect;
  motion: string;
  opacity: number;
}

export type EncoderSpectrumSource = Pick<
  EncoderSpectrumFrameRequest,
  'mediaId' | 'mediaMs' | 'gain'
>;

export interface EncoderMonitorSpectrum {
  clipId: string;
  order: number;
  opacity: number;
  source: EncoderSpectrumSource;
  spectrum: EncoderSpectrum;
}

export interface EncoderSpectrumHandles {
  clipId: string;
  start: EncoderPoint;
  end: EncoderPoint;
  polar: boolean;
  locked: boolean;
}

export interface EncoderMonitorFrame {
  layers: EncoderMonitorLayer[];
  spectra: EncoderMonitorSpectrum[];
  name: string;
  title: string | null;
  titleOpacity: number;
  titleOrder: number;
}

export interface EncoderMonitorBox {
  clipId: string;
  picture: EncoderRect;
  locked: boolean;
}

export interface EncoderDropSlot {
  startMs: number;
  durationMs: number;
}

export interface EncoderMediaDrag {
  projectId: number;
  media: EncoderMedia;
  clientX: number;
  clientY: number;
  trackId: string | null;
  slot: EncoderDropSlot | null;
}

export interface EncoderClipDrag {
  clipId: string;
  edge: EncoderClipEdge;
  origin: EncoderClip;
}

export interface EncoderPreset {
  id: string;
  icon: string;
  labelKey: LanguageKey;
  hintKey: LanguageKey;
  settings: Partial<EncoderExportSettings>;
}

export interface EncoderOption<T extends string | number> {
  value: T;
  label: string;
}
