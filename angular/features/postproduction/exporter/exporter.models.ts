import { ExporterClip, ExporterMedia, ExportSettings } from '@services/models/exporter.models';
import { ExporterEpisodeSummary } from '@services/models/exporter.models';
import { ExporterFit, ExporterFormat, ExporterMediaKind } from '@services/models/exporter.models';
import { ExporterTrack, ExporterTrackKind, ExporterUnit } from '@services/models/exporter.models';
import { LanguageKey } from '@shared/language/language.models';

export type ExporterTool = 'select' | 'razor' | 'stretch';

export type ExporterBrowserTab = 'library' | 'project' | 'sequences';

export type ExporterMediaScope = Exclude<ExporterBrowserTab, 'sequences'>;

export type ExporterZoomEdge = 'start' | 'end';

export type ExporterClipEdge = 'move' | 'start' | 'end' | 'stretch-start' | 'stretch-end';

export type ExporterEpisodeStatus = 'empty' | 'ready' | 'rendering' | 'exported';

export type ExporterEpisodeScope = 'current' | 'all' | 'pick';

export type ExporterSpectrumShape = 'bars' | 'mirror' | 'dots' | 'wave' | 'ring' | 'blob';

export interface ExporterChapterSpan {
  from: number;
  to: number;
}

export interface ExporterSequenceDraft {
  key: string;
  id: string;
  title: string;
  unitIds: string[];
  rebuild: boolean;
}

export interface ExporterSequenceRow {
  key: string;
  no: number;
  code: string;
  title: string;
  whole: boolean;
  chapters: number;
  durationMs: number;
  assembled: boolean;
  rebuild: boolean;
  build: boolean;
}

export interface ExporterChapter {
  unit: ExporterUnit;
  narrationId: string | null;
  durationMs: number;
}

export interface ExporterChapterRow extends ExporterChapter {
  selected: boolean;
  owner: string | null;
}

export interface ExporterChapterToggle {
  unitIds: string[];
  selected: boolean;
}

export interface ExporterEpisodeRow {
  episode: ExporterEpisodeSummary;
  active: boolean;
  status: ExporterEpisodeStatus;
  units: ExporterUnit[];
}

export interface ExporterSpectrumPalette {
  id: string;
  color: string;
  accent: string;
}

export interface ExporterSpectrumRequest {
  shape: ExporterSpectrumShape;
  palette: ExporterSpectrumPalette;
  trackId: string;
}

export interface ExporterSpectrumCue {
  mediaId: string;
  mediaMs: number;
}

export interface ExporterMonitorSpectrum {
  shape: ExporterSpectrumShape;
  color: string;
  accent: string;
  cue: ExporterSpectrumCue | null;
}

export interface ExporterView {
  selectedClipId: string | null;
  playheadMs: number;
  pxPerSec: number;
  playing: boolean;
  snapping: boolean;
  tool: ExporterTool;
  browserTab: ExporterBrowserTab;
  binQuery: string;
  binCollapsed: string[];
  markInMs: number | null;
  markOutMs: number | null;
}

export interface ExporterViewport {
  left: number;
  right: number;
}

export interface ExporterAddTrackOption {
  kind: ExporterTrackKind;
  icon: string;
  labelKey: LanguageKey;
  tipKey: LanguageKey;
}

export interface ExporterToolOption {
  tool: ExporterTool;
  icon: string;
  labelKey: LanguageKey;
  shortcut: string;
}

export interface ExporterZoomRange {
  start: number;
  end: number;
}

export interface ExporterZoomResize {
  range: ExporterZoomRange;
  edge: ExporterZoomEdge;
}

export interface ExporterSpan {
  offset: number;
  width: number;
}

export interface ExporterClipBox {
  clip: ExporterClip;
  media: ExporterMedia;
  left: number;
  width: number;
  selected: boolean;
  fadeWidth: number;
  label: string;
  speedLabel: string | null;
  repeatMarks: number[];
}

export interface ExporterLaneItem {
  clip: ExporterClip;
  media: ExporterMedia;
}

export interface ExporterLaneScale {
  pxPerSec: number;
  selectedClipId: string | null;
  viewport: ExporterViewport;
}

export interface ExporterTrackLane {
  track: ExporterTrack;
  code: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  items: ExporterLaneItem[];
}

export interface ExporterTrackRow extends ExporterTrackLane {
  boxes: ExporterClipBox[];
}

export interface ExporterRulerTick {
  left: number;
  label: string | null;
}

export interface ExporterBinSection {
  label: string | null;
  items: ExporterMedia[];
}

export interface ExporterBinGroup {
  id: string;
  icon: string;
  labelKey: LanguageKey;
  items: ExporterMedia[];
  sections: ExporterBinSection[];
  collapsed: boolean;
}

export interface ExporterMonitorVideo {
  url: string;
  mediaMs: number;
  volume: number;
  rate: number;
}

export interface ExporterNarrationGroup {
  label: string;
  items: ExporterMedia[];
}

export interface ExporterRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ExporterPoint {
  x: number;
  y: number;
}

export interface ExporterStageSize {
  width: number;
  height: number;
}

export type ExporterCorner = 'nw' | 'ne' | 'sw' | 'se';

export type ExporterTransformMode = 'move' | 'resize';

export interface ExporterTransformDrag {
  mode: ExporterTransformMode;
  origin: ExporterClip;
  picture: ExporterRect;
  start: ExporterPoint;
}

export interface ExporterTransformPatch {
  x: number;
  y: number;
  scale: number;
}

export interface ExporterMonitorLayer {
  clipId: string;
  order: number;
  name: string;
  kind: ExporterMediaKind;
  fit: ExporterFit;
  source: string | null;
  video: ExporterMonitorVideo | null;
  bound: ExporterRect;
  picture: ExporterRect;
  motion: string;
  opacity: number;
}

export interface ExporterStoryShot {
  timing: ExporterClip;
  url: string;
}

export interface ExporterMonitorFrame {
  layers: ExporterMonitorLayer[];
  name: string;
  title: string | null;
  titleOpacity: number;
  titleOrder: number;
}

export interface ExporterMonitorBox {
  clipId: string;
  picture: ExporterRect;
}

export interface ExporterDropSlot {
  startMs: number;
  durationMs: number;
}

export interface ExporterMediaDrag {
  projectId: number;
  media: ExporterMedia;
  clientX: number;
  clientY: number;
  trackId: string | null;
  slot: ExporterDropSlot | null;
}

export interface ExporterClipDrag {
  clipId: string;
  edge: ExporterClipEdge;
  origin: ExporterClip;
}

export interface ExporterFormatOption {
  value: ExporterFormat;
  icon: string;
  labelKey: LanguageKey;
  hintKey: LanguageKey;
  settings: Partial<ExportSettings>;
}

export interface ExporterOption<T extends string | number> {
  value: T;
  label: string;
}
