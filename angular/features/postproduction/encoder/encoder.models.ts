import { EncoderClip, EncoderExportSettings, EncoderMedia } from '@services/models/encoder.models';
import { EncoderMediaKind, EncoderMediaSource } from '@services/models/encoder.models';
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

export interface EncoderMonitorFrame {
  thumb: string | null;
  video: EncoderMonitorVideo | null;
  kind: EncoderMediaKind | null;
  name: string;
  transform: string;
  opacity: number;
  title: string | null;
  titleOpacity: number;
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
