import { ExporterPoint, ExporterSpectrumShape, ExporterStageSize } from './exporter.models';

export interface SpectrumPaint {
  shape: ExporterSpectrumShape;
  color: string;
  accent: string;
  levels: number[];
  size: ExporterStageSize;
}

type SpectrumPainter = (context: CanvasRenderingContext2D, paint: SpectrumPaint) => void;

const STRIP_PADDING = 12;
const BAR_WIDTH = 18;
const MIN_LENGTH = 0.01;
const DOT_PITCH = 30;
const DOT_ROWS = 12;
const DOT_RADIUS = 10;
const WAVE_WIDTH = 6;
const FILL_ALPHA = 0.35;
const RING_RADIUS = 300;
const RING_STUB = 4;
const RING_REACH = 200;
const RING_WIDTH = 9;
const BLOB_POOL = 2;
const BLOB_RADIUS = 320;
const BLOB_REACH = 180;
const BLOB_WIDTH = 8;
const FULL_TURN = Math.PI * 2;

const PAINTERS: Record<ExporterSpectrumShape, SpectrumPainter> = {
  bars: paintBars,
  mirror: paintMirror,
  dots: paintDots,
  wave: paintWave,
  ring: paintRing,
  blob: paintBlob,
};

export function paintSpectrum(context: CanvasRenderingContext2D, paint: SpectrumPaint): void {
  const { width, height } = paint.size;
  const gradient = context.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, paint.color);
  gradient.addColorStop(1, paint.accent);
  context.clearRect(0, 0, width, height);
  context.fillStyle = gradient;
  context.strokeStyle = gradient;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.globalAlpha = 1;
  PAINTERS[paint.shape](context, paint);
}

function addSegment(
  context: CanvasRenderingContext2D,
  from: ExporterPoint,
  to: ExporterPoint,
): void {
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
}

function averagePairs(levels: number[]): number[] {
  const pooled: number[] = [];
  for (let index = 0; index + 1 < levels.length; index += BLOB_POOL) {
    pooled.push((levels[index] + levels[index + 1]) / BLOB_POOL);
  }
  return pooled;
}

function closedCurve(points: ExporterPoint[]): Path2D {
  const path = new Path2D();
  const start = middleOf(points[points.length - 1], points[0]);
  path.moveTo(start.x, start.y);
  for (let index = 0; index < points.length; index++) {
    curveThrough(path, points[index], points[(index + 1) % points.length]);
  }
  path.closePath();
  return path;
}

function curveThrough(path: Path2D, point: ExporterPoint, next: ExporterPoint): void {
  const middle = middleOf(point, next);
  path.quadraticCurveTo(point.x, point.y, middle.x, middle.y);
}

function fillAndStroke(context: CanvasRenderingContext2D, path: Path2D, width: number): void {
  context.globalAlpha = FILL_ALPHA;
  context.fill(path);
  context.globalAlpha = 1;
  context.lineWidth = width;
  context.stroke(path);
}

function middleOf(from: ExporterPoint, to: ExporterPoint): ExporterPoint {
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
}

function mirrored(levels: number[]): number[] {
  return [...levels, ...[...levels].reverse()];
}

function openCurve(points: ExporterPoint[]): Path2D {
  const path = new Path2D();
  const last = points[points.length - 1];
  path.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length - 1; index++) {
    curveThrough(path, points[index], points[index + 1]);
  }
  path.lineTo(last.x, last.y);
  return path;
}

function paintBars(context: CanvasRenderingContext2D, { levels, size }: SpectrumPaint): void {
  const pitch = size.width / levels.length;
  const base = size.height - STRIP_PADDING;
  context.lineWidth = BAR_WIDTH;
  context.beginPath();
  for (let index = 0; index < levels.length; index++) {
    const x = (index + 0.5) * pitch;
    const length = Math.max(MIN_LENGTH, levels[index] * stripSpan(size));
    addSegment(context, { x, y: base }, { x, y: base - length });
  }
  context.stroke();
}

function paintBlob(context: CanvasRenderingContext2D, { levels, size }: SpectrumPaint): void {
  const ring = smoothed(mirrored(averagePairs(levels)), true);
  const points: ExporterPoint[] = [];
  for (let index = 0; index < ring.length; index++) {
    const radius = BLOB_RADIUS + ring[index] * BLOB_REACH;
    points.push(polarPoint(size, index, ring.length, radius));
  }
  fillAndStroke(context, closedCurve(points), BLOB_WIDTH);
}

function paintDots(context: CanvasRenderingContext2D, { levels, size }: SpectrumPaint): void {
  context.beginPath();
  for (let index = 0; index < levels.length; index++) {
    const x = (index + 0.5) * DOT_PITCH;
    const lit = Math.max(1, Math.round(levels[index] * DOT_ROWS));
    for (let row = 0; row < lit; row++) {
      const y = size.height - (row + 0.5) * DOT_PITCH;
      context.moveTo(x + DOT_RADIUS, y);
      context.arc(x, y, DOT_RADIUS, 0, FULL_TURN);
    }
  }
  context.fill();
}

function paintMirror(context: CanvasRenderingContext2D, { levels, size }: SpectrumPaint): void {
  const pitch = size.width / levels.length;
  const middle = size.height / 2;
  context.lineWidth = BAR_WIDTH;
  context.beginPath();
  for (let index = 0; index < levels.length; index++) {
    const x = (index + 0.5) * pitch;
    const half = Math.max(MIN_LENGTH, levels[index] * (middle - STRIP_PADDING));
    addSegment(context, { x, y: middle - half }, { x, y: middle + half });
  }
  context.stroke();
}

function paintRing(context: CanvasRenderingContext2D, { levels, size }: SpectrumPaint): void {
  const ring = mirrored(levels);
  context.lineWidth = RING_WIDTH;
  context.beginPath();
  for (let index = 0; index < ring.length; index++) {
    const outer = RING_RADIUS + RING_STUB + ring[index] * RING_REACH;
    const from = polarPoint(size, index, ring.length, RING_RADIUS);
    addSegment(context, from, polarPoint(size, index, ring.length, outer));
  }
  context.stroke();
}

function paintWave(context: CanvasRenderingContext2D, { levels, size }: SpectrumPaint): void {
  const pitch = size.width / levels.length;
  const base = size.height - STRIP_PADDING;
  const heights = smoothed(levels, false);
  const points: ExporterPoint[] = [{ x: 0, y: base }];
  for (let index = 0; index < heights.length; index++) {
    points.push({ x: (index + 0.5) * pitch, y: base - heights[index] * stripSpan(size) });
  }
  points.push({ x: size.width, y: base });
  fillAndStroke(context, openCurve(points), WAVE_WIDTH);
}

function polarPoint(
  size: ExporterStageSize,
  index: number,
  count: number,
  radius: number,
): ExporterPoint {
  const angle = Math.PI / 2 + ((index + 0.5) * FULL_TURN) / count;
  return {
    x: size.width / 2 + Math.cos(angle) * radius,
    y: size.height / 2 + Math.sin(angle) * radius,
  };
}

function smoothed(levels: number[], circular: boolean): number[] {
  const last = levels.length - 1;
  const result: number[] = [];
  for (let index = 0; index <= last; index++) {
    const before = index > 0 ? index - 1 : circular ? last : index;
    const after = index < last ? index + 1 : circular ? 0 : index;
    result.push((levels[before] + levels[index] * 2 + levels[after]) / 4);
  }
  return result;
}

function stripSpan(size: ExporterStageSize): number {
  return size.height - STRIP_PADDING * 2;
}
