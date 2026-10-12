import { ChangeDetectionStrategy, Component, computed, effect, ElementRef } from '@angular/core';
import { input, viewChild } from '@angular/core';

import { ExporterSpectrumShape, ExporterStageSize } from '../exporter.models';
import { spectrumSize } from '../exporter.spectrum';
import { paintSpectrum, SpectrumPaint } from '../exporter.spectrum.paint';

function renderSurface(canvas: HTMLCanvasElement, paint: SpectrumPaint, density: number): void {
  const width = Math.round(paint.size.width * density);
  const height = Math.round(paint.size.height * density);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d');
  if (context) {
    context.setTransform(density, 0, 0, density, 0, 0);
    paintSpectrum(context, paint);
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-spectrum-canvas',
  host: { 'data-testid': 'exporter-spectrum-canvas', class: 'contents' },
  templateUrl: './spectrum-canvas.component.html',
})
export class ExporterSpectrumCanvas {
  private readonly surface = viewChild<ElementRef<HTMLCanvasElement>>('surface');

  readonly accent = input.required<string>();
  readonly color = input.required<string>();
  readonly density = input(1);
  readonly levels = input.required<number[]>();
  readonly shape = input.required<ExporterSpectrumShape>();
  readonly size = computed(this.buildSize.bind(this));

  constructor() {
    effect(this.draw.bind(this));
  }

  private buildSize(): ExporterStageSize {
    return spectrumSize(this.shape());
  }

  private draw(): void {
    const canvas = this.surface()?.nativeElement;
    const paint: SpectrumPaint = {
      shape: this.shape(),
      color: this.color(),
      accent: this.accent(),
      levels: this.levels(),
      size: this.size(),
    };
    const density = this.density();
    if (canvas) {
      renderSurface(canvas, paint, density);
    }
  }
}
