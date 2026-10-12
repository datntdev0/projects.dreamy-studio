import { ExporterClip, ExporterMedia } from '@services/models/exporter.models';
import { LanguageKey } from '@shared/language/language.models';

import { ExporterPoint, ExporterRect, ExporterStageSize } from './exporter.models';
import { ExporterTransformDrag, ExporterTransformPatch } from './exporter.models';

export const SCALE_MIN = 5;
export const SCALE_MAX = 400;
export const SCALE_DEFAULT = 100;
export const OFFSET_MAX = 100;
export const OVERLAY_SCALE = 50;
export const NUDGE_STEP = 0.5;
export const NUDGE_STEP_COARSE = 5;
export const SNAP_SCREEN_PX = 6;

export type ExporterTransformField = 'x' | 'y' | 'scale';

export interface ExporterTransformControl {
  field: ExporterTransformField;
  labelKey: LanguageKey;
  min: number;
  max: number;
  step: number;
  digits: number;
  origin: number;
}

export const TRANSFORM_CONTROLS: ExporterTransformControl[] = [
  {
    field: 'scale',
    labelKey: 'exporter.inspector.scale',
    min: SCALE_MIN,
    max: SCALE_MAX,
    step: 1,
    digits: 0,
    origin: SCALE_DEFAULT,
  },
  {
    field: 'x',
    labelKey: 'exporter.inspector.positionX',
    min: -OFFSET_MAX,
    max: OFFSET_MAX,
    step: 0.5,
    digits: 1,
    origin: 0,
  },
  {
    field: 'y',
    labelKey: 'exporter.inspector.positionY',
    min: -OFFSET_MAX,
    max: OFFSET_MAX,
    step: 0.5,
    digits: 1,
    origin: 0,
  },
];

const PERCENT = 100;
const CENTER = 50;
const PRECISION = 100;
const SNAP_LINES = [0, CENTER, PERCENT];
const FRAME_EDGES = [0, PERCENT];

function rounded(value: number): number {
  return Math.round(value * PRECISION) / PRECISION;
}

export function clampOffset(value: number): number {
  return rounded(Math.min(OFFSET_MAX, Math.max(-OFFSET_MAX, value)));
}

export function clampScale(value: number): number {
  return rounded(Math.min(SCALE_MAX, Math.max(SCALE_MIN, value)));
}

export function clampField(field: ExporterTransformField, value: number): number {
  const safe = Number.isFinite(value) ? value : field === 'scale' ? SCALE_DEFAULT : 0;
  return field === 'scale' ? clampScale(safe) : clampOffset(safe);
}

export function isDefaultTransform(clip: ExporterClip): boolean {
  return clip.x === 0 && clip.y === 0 && clip.scale === SCALE_DEFAULT && clip.fit === 'cover';
}

function rectAround(x: number, y: number, width: number, height: number): ExporterRect {
  return { left: CENTER + x - width / 2, top: CENTER + y - height / 2, width, height };
}

export function boundRect(clip: ExporterClip): ExporterRect {
  const size = clampScale(clip.scale);
  return rectAround(clip.x, clip.y, size, size);
}

export function pictureRect(
  clip: ExporterClip,
  media: ExporterMedia | null,
  ratio: number,
): ExporterRect {
  const bound = boundRect(clip);
  if (clip.fit === 'cover' || !media?.width || !media.height) {
    return bound;
  }
  const aspect = media.width / media.height;
  const wide = aspect >= ratio;
  const width = wide ? bound.width : (bound.width * aspect) / ratio;
  const height = wide ? (bound.height * ratio) / aspect : bound.height;
  return rectAround(clip.x, clip.y, width, height);
}

function snapShift(center: number, half: number, threshold: number): number {
  let best = 0;
  let distance = threshold;
  for (const line of [center - half, center, center + half]) {
    for (const target of SNAP_LINES) {
      const delta = target - line;
      if (Math.abs(delta) <= distance) {
        best = delta;
        distance = Math.abs(delta);
      }
    }
  }
  return best;
}

function toPercent(pixels: number, extent: number): number {
  return extent > 0 ? (pixels / extent) * PERCENT : 0;
}

export function movedTransform(
  drag: ExporterTransformDrag,
  pointer: ExporterPoint,
  stage: ExporterStageSize,
  snap: boolean,
): ExporterTransformPatch {
  const { origin, picture, start } = drag;
  const x = origin.x + toPercent(pointer.x - start.x, stage.width);
  const y = origin.y + toPercent(pointer.y - start.y, stage.height);
  const shiftX = snap
    ? snapShift(CENTER + x, picture.width / 2, toPercent(SNAP_SCREEN_PX, stage.width))
    : 0;
  const shiftY = snap
    ? snapShift(CENTER + y, picture.height / 2, toPercent(SNAP_SCREEN_PX, stage.height))
    : 0;
  return { x: clampOffset(x + shiftX), y: clampOffset(y + shiftY), scale: origin.scale };
}

function distance(from: ExporterPoint, to: ExporterPoint): number {
  return Math.hypot(from.x - to.x, from.y - to.y);
}

function edgeHalf(center: number, half: number, threshold: number): number {
  let best = half;
  let gap = threshold;
  for (const edge of FRAME_EDGES) {
    const needed = Math.abs(edge - center);
    if (Math.abs(needed - half) <= gap) {
      best = needed;
      gap = Math.abs(needed - half);
    }
  }
  return best;
}

function snappedFactor(
  drag: ExporterTransformDrag,
  factor: number,
  stage: ExporterStageSize,
): number {
  const { origin, picture } = drag;
  const halfWidth = (picture.width / 2) * factor;
  const halfHeight = (picture.height / 2) * factor;
  const nearX = edgeHalf(CENTER + origin.x, halfWidth, toPercent(SNAP_SCREEN_PX, stage.width));
  const nearY = edgeHalf(CENTER + origin.y, halfHeight, toPercent(SNAP_SCREEN_PX, stage.height));
  const gapX = Math.abs(nearX - halfWidth) * stage.width;
  const gapY = Math.abs(nearY - halfHeight) * stage.height;
  if (nearX === halfWidth && nearY === halfHeight) {
    return factor;
  }
  const useX = nearX !== halfWidth && (nearY === halfHeight || gapX <= gapY);
  return useX ? nearX / (picture.width / 2) : nearY / (picture.height / 2);
}

export function resizedTransform(
  drag: ExporterTransformDrag,
  pointer: ExporterPoint,
  stage: ExporterStageSize,
  snap: boolean,
): ExporterTransformPatch {
  const { origin, start } = drag;
  const center = {
    x: ((CENTER + origin.x) / PERCENT) * stage.width,
    y: ((CENTER + origin.y) / PERCENT) * stage.height,
  };
  const reach = distance(start, center);
  const raw = reach > 0 ? distance(pointer, center) / reach : 1;
  const factor = snap ? snappedFactor(drag, raw, stage) : raw;
  return { x: origin.x, y: origin.y, scale: clampScale(origin.scale * factor) };
}

export function nudgedTransform(
  clip: ExporterClip,
  dx: number,
  dy: number,
): ExporterTransformPatch {
  return { x: clampOffset(clip.x + dx), y: clampOffset(clip.y + dy), scale: clip.scale };
}
