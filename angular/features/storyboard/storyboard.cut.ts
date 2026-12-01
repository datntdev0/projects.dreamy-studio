import { SheetLayout, StoryboardFrame } from './storyboard.models';

const BLANK_LUMA = 245;
const BLANK_RATIO = 0.02;
const SEARCH_RATIO = 0.25;
const FRAME_TYPE = 'image/png';

interface Span {
  start: number;
  end: number;
}

interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise(bindImageLoad.bind(null, src));
}

function bindImageLoad(
  src: string,
  resolve: (image: HTMLImageElement) => void,
  reject: (reason: unknown) => void,
): void {
  const image = new Image();
  image.onload = resolve.bind(null, image);
  image.onerror = reject;
  image.src = src;
}

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function pixelsOf(image: HTMLImageElement): Pixels {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const context = canvasOf(width, height).getContext('2d', { willReadFrequently: true });
  context?.drawImage(image, 0, 0);
  const data = context?.getImageData(0, 0, width, height).data ?? new Uint8ClampedArray();
  return { data, width, height };
}

function isInk(pixels: Pixels, x: number, y: number): boolean {
  const offset = (y * pixels.width + x) * 4;
  const luma =
    0.299 * pixels.data[offset] + 0.587 * pixels.data[offset + 1] + 0.114 * pixels.data[offset + 2];
  return luma < BLANK_LUMA;
}

function columnProfile(pixels: Pixels): boolean[] {
  return Array.from({ length: pixels.width }, (_, x) => isBlankLine(pixels, x, true));
}

function rowProfile(pixels: Pixels): boolean[] {
  return Array.from({ length: pixels.height }, (_, y) => isBlankLine(pixels, y, false));
}

function isBlankLine(pixels: Pixels, line: number, vertical: boolean): boolean {
  const length = vertical ? pixels.height : pixels.width;
  let ink = 0;
  for (let step = 0; step < length; step++) {
    if (vertical ? isInk(pixels, line, step) : isInk(pixels, step, line)) {
      ink++;
    }
  }
  return ink / Math.max(length, 1) < BLANK_RATIO;
}

function contentSpan(blank: boolean[]): Span {
  const margin = blank.indexOf(false);
  const end = blank.length - margin;
  return margin < 0 || end <= margin ? { start: 0, end: blank.length } : { start: margin, end };
}

function widestGap(blank: boolean[], from: number, to: number): Span | null {
  let best: Span | null = null;
  let start = -1;
  for (let index = from; index <= to; index++) {
    const open = index < to && blank[index];
    if (open && start < 0) {
      start = index;
    } else if (!open && start >= 0) {
      best = !best || index - start > best.end - best.start ? { start, end: index } : best;
      start = -1;
    }
  }
  return best;
}

function splitSpans(blank: boolean[], parts: number): Span[] {
  const content = contentSpan(blank);
  const size = (content.end - content.start) / parts;
  const spans: Span[] = [];
  let cursor = content.start;
  for (let part = 1; part < parts; part++) {
    const ideal = Math.round(content.start + size * part);
    const reach = Math.round(size * SEARCH_RATIO);
    const gap = widestGap(blank, Math.max(cursor, ideal - reach), ideal + reach);
    spans.push({ start: cursor, end: gap ? gap.start : ideal });
    cursor = gap ? gap.end : ideal;
  }
  spans.push({ start: cursor, end: content.end });
  return spans;
}

function cutCell(
  image: HTMLImageElement,
  layout: SheetLayout,
  columns: Span[],
  rows: Span[],
  index: number,
): StoryboardFrame {
  const row = Math.floor(index / layout.cols);
  const col = index % layout.cols;
  const x = columns[col];
  const y = rows[row];
  const width = Math.max(x.end - x.start, 1);
  const height = Math.max(y.end - y.start, 1);
  const canvas = canvasOf(width, height);
  canvas.getContext('2d')?.drawImage(image, x.start, y.start, width, height, 0, 0, width, height);
  return { index, row, col, src: canvas.toDataURL(FRAME_TYPE) };
}

function boundsOf(pixels: Pixels, layout: SheetLayout): { columns: Span[]; rows: Span[] } {
  return {
    columns: splitSpans(columnProfile(pixels), layout.cols),
    rows: splitSpans(rowProfile(pixels), layout.rows),
  };
}

export async function cutSheet(
  src: string,
  layout: SheetLayout,
  count: number,
): Promise<StoryboardFrame[]> {
  const image = await loadImage(src);
  const { columns, rows } = boundsOf(pixelsOf(image), layout);
  const indexes = Array.from({ length: Math.min(count, layout.rows * layout.cols) }, indexAt);
  return indexes.map(cutCell.bind(null, image, layout, columns, rows));
}

function indexAt(_: unknown, index: number): number {
  return index;
}
