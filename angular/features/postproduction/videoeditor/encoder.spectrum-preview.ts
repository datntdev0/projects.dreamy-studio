import { EncoderSpectrum } from '@services/models/encoder.models';

import { EncoderMonitorSpectrum, EncoderStageSize } from './encoder.models';
import { EncoderSpectrumAnalyzer } from './encoder.spectrum-analysis';

export type EncoderSpectrumPcmFetch = (mediaId: string) => Promise<ArrayBuffer>;

interface BarFrame {
  width: number;
  height: number;
  scale: number;
}

const PCM_CACHE_MAX = 3;
const PERCENT = 100;
const BAR_FILL = 0.7;
const MIN_LEVEL = 0.04;
const DEGENERATE = 1e-6;

function canvasSide(css: number, ratio: number): number {
  return Math.max(1, Math.round(css * ratio));
}

function resizeCanvas(canvas: HTMLCanvasElement, size: EncoderStageSize): void {
  const ratio = window.devicePixelRatio || 1;
  const width = canvasSide(size.width, ratio);
  const height = canvasSide(size.height, ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

function drawBars(
  context: CanvasRenderingContext2D,
  levels: number[],
  spectrum: EncoderSpectrum,
  frame: BarFrame,
): void {
  const startX = (spectrum.startX / PERCENT) * frame.width;
  const startY = (spectrum.startY / PERCENT) * frame.height;
  const deltaX = (spectrum.endX / PERCENT) * frame.width - startX;
  const deltaY = (spectrum.endY / PERCENT) * frame.height - startY;
  const length = Math.hypot(deltaX, deltaY);
  if (length < DEGENERATE || levels.length === 0) {
    return;
  }
  const slot = length / levels.length;
  const barWidth = Math.max(1, slot * BAR_FILL);
  const reach = spectrum.barHeight * frame.scale;
  context.save();
  context.translate(startX, startY);
  context.rotate(Math.atan2(deltaY, deltaX));
  context.globalAlpha = spectrum.barOpacity / PERCENT;
  context.fillStyle = spectrum.barColor;
  for (let index = 0; index < levels.length; index++) {
    const barLength = Math.max(MIN_LEVEL, levels[index]) * reach;
    context.fillRect(slot * (index + 0.5) - barWidth / 2, -barLength, barWidth, barLength);
  }
  context.restore();
}

export class EncoderSpectrumPreview {
  private readonly analyzer = new EncoderSpectrumAnalyzer();
  private readonly pcm = new Map<string, Int16Array | null>();
  private readonly loading = new Set<string>();

  constructor(
    private readonly fetchPcm: EncoderSpectrumPcmFetch,
    private readonly loaded: () => void,
  ) {}

  draw(
    canvas: HTMLCanvasElement,
    layer: EncoderMonitorSpectrum,
    size: EncoderStageSize,
    referenceHeight: number,
  ): void {
    if (size.width <= 0 || size.height <= 0) {
      return;
    }
    resizeCanvas(canvas, size);
    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
    const { spectrum, source } = layer;
    const pcm = source.mediaId ? this.pcmOf(source.mediaId) : null;
    const levels = this.analyzer.levels(pcm, source.mediaMs, source.gain, spectrum.bars);
    const scale = canvas.height / Math.max(1, referenceHeight);
    drawBars(context, levels, spectrum, { width: canvas.width, height: canvas.height, scale });
  }

  private pcmOf(mediaId: string): Int16Array | null {
    const cached = this.pcm.get(mediaId);
    if (cached !== undefined) {
      this.pcm.delete(mediaId);
      this.pcm.set(mediaId, cached);
      return cached;
    }
    if (!this.loading.has(mediaId)) {
      this.loading.add(mediaId);
      void this.load(mediaId);
    }
    return null;
  }

  private async load(mediaId: string): Promise<void> {
    let samples: Int16Array | null = null;
    try {
      samples = new Int16Array(await this.fetchPcm(mediaId));
    } catch {
      samples = null;
    }
    this.loading.delete(mediaId);
    this.pcm.set(mediaId, samples);
    for (const key of [...this.pcm.keys()].slice(0, Math.max(0, this.pcm.size - PCM_CACHE_MAX))) {
      this.pcm.delete(key);
    }
    this.loaded();
  }
}
