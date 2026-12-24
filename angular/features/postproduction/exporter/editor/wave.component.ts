import { ChangeDetectionStrategy, Component, computed, effect, ElementRef } from '@angular/core';
import { input, viewChild } from '@angular/core';
import { ExporterWaveform } from '@services/models/exporter.models';

import { ExporterClipBox, ExporterSpan, ExporterViewport } from '../exporter.models';
import { pxToMs, visibleSpan, waveColumns, waveGain } from '../exporter.rules';

const WAVE_ALPHA = 0.75;
const MUTED_ALPHA = 0.3;
const FALLBACK_COLOR = '#3fb950';

function paintColumns(
  context: CanvasRenderingContext2D,
  levels: number[],
  gain: number,
  height: number,
): void {
  const middle = height / 2;
  for (let column = 0; column < levels.length; column++) {
    const half = Math.min(1, levels[column] * gain) * middle;
    const size = Math.max(1, Math.round(half * 2));
    context.fillRect(column, middle - size / 2, 1, size);
  }
}

interface WavePaint {
  levels: number[];
  gain: number;
  alpha: number;
}

function renderSurface(canvas: HTMLCanvasElement, span: ExporterSpan, paint: WavePaint): void {
  const ratio = globalThis.devicePixelRatio || 1;
  const height = canvas.clientHeight;
  canvas.width = Math.round(span.width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext('2d');
  if (!context || span.width <= 0 || height <= 0) {
    return;
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.fillStyle = getComputedStyle(canvas).getPropertyValue('--kc').trim() || FALLBACK_COLOR;
  context.globalAlpha = paint.alpha;
  paintColumns(context, paint.levels, paint.gain, height);
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-wave',
  host: {
    'data-testid': 'exporter-editor-wave',
    class: 'exp-wave',
    '[style.left.px]': 'span().offset',
    '[style.width.px]': 'span().width',
  },
  templateUrl: './wave.component.html',
})
export class ExporterEditorWave {
  private readonly surface = viewChild<ElementRef<HTMLCanvasElement>>('surface');

  readonly box = input.required<ExporterClipBox>();
  readonly waveform = input.required<ExporterWaveform>();
  readonly viewport = input.required<ExporterViewport>();
  readonly pxPerSec = input.required<number>();
  readonly height = input.required<number>();
  readonly muted = input(false);
  readonly span = computed(this.buildSpan.bind(this));

  constructor() {
    effect(this.draw.bind(this));
  }

  private draw(): void {
    const canvas = this.surface()?.nativeElement;
    this.height();
    const span = this.span();
    const levels = this.levelsFor(span);
    const alpha = this.muted() ? MUTED_ALPHA : WAVE_ALPHA;
    const gain = waveGain(this.box().clip.volume);
    if (canvas) {
      renderSurface(canvas, span, { levels, gain, alpha });
    }
  }

  private levelsFor(span: ExporterSpan): number[] {
    const inMs = this.box().clip.inMs;
    const pxPerSec = this.pxPerSec();
    const { rate, peaks } = this.waveform();
    const fromMs = inMs + pxToMs(span.offset, pxPerSec);
    const toMs = inMs + pxToMs(span.offset + span.width, pxPerSec);
    return waveColumns(peaks, rate, fromMs, toMs, span.width);
  }

  private buildSpan(): ExporterSpan {
    const box = this.box();
    return visibleSpan(box.left, box.width, this.viewport());
  }
}
