import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { ExporterSpectrumCanvas } from '../_components/spectrum-canvas.component';
import { ExporterMonitorSpectrum } from '../exporter.models';
import { clipById } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { monitorSpectrum, spectrumLevels } from '../exporter.spectrum';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-spectrum',
  host: { 'data-testid': 'exporter-editor-spectrum', class: 'contents' },
  imports: [ExporterSpectrumCanvas],
  templateUrl: './spectrum.component.html',
})
export class ExporterEditorSpectrum {
  private readonly exporter = inject(ExporterService);

  readonly clipId = input.required<string>();
  readonly projectId = input.required<number>();
  readonly spectrum = computed(this.buildSpectrum.bind(this));
  readonly levels = computed(this.buildLevels.bind(this));

  private buildLevels(): number[] {
    const cue = this.spectrum()?.cue;
    const source = cue ? this.exporter.spectrumOf(this.projectId(), cue.mediaId) : null;
    return spectrumLevels(source, cue?.mediaMs ?? 0);
  }

  private buildSpectrum(): ExporterMonitorSpectrum | null {
    const projectId = this.projectId();
    const timeline = this.exporter.timelineOf(projectId);
    const clip = timeline ? clipById(timeline, this.clipId()) : null;
    const playheadMs = this.exporter.viewOf(projectId).playheadMs;
    return timeline && clip ? monitorSpectrum(timeline, clip, playheadMs) : null;
  }
}
