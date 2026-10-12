import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect } from '@angular/core';
import { inject, signal, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { Picker } from '@components/picker';
import { TabsService } from '@layout/tabs.service';
import { ExporterTimeline } from '@services/models/exporter.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';

import { ExporterSpectrumCanvas } from '../_components/spectrum-canvas.component';
import { ExporterDialogsService } from '../exporter.dialogs.service';
import { ExporterOption, ExporterSpectrumPalette } from '../exporter.models';
import { ExporterSpectrumShape } from '../exporter.models';
import { ExporterService } from '../exporter.service';
import { demoLevels, hasSpectrumRoom, paletteKey, shapeHintKey } from '../exporter.spectrum';
import { shapeKey, SPECTRUM_PALETTES, SPECTRUM_SHAPES } from '../exporter.spectrum';
import { spectrumSources } from '../exporter.spectrum';

const DEMO_TICK_MS = 40;
const SECOND = 1000;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-spectrum-dialog',
  host: { 'data-testid': 'exporter-spectrum-dialog' },
  imports: [Icon, CoreModule, ExporterSpectrumCanvas, ModeOption, Picker],
  templateUrl: './spectrum.dialog.html',
})
export class ExporterSpectrumDialog {
  private readonly dialogs = inject(ExporterDialogsService);
  private readonly exporter = inject(ExporterService);
  private readonly projects = inject(ProjectContextService);
  private readonly tabs = inject(TabsService);
  private readonly sourceChoice = signal<string | null>(null);
  private demoTimer: ReturnType<typeof setInterval> | undefined;

  readonly loading = this.exporter.loading;
  readonly palette = signal<ExporterSpectrumPalette>(SPECTRUM_PALETTES[0]);
  readonly palettes = SPECTRUM_PALETTES;
  readonly shape = signal<ExporterSpectrumShape>(SPECTRUM_SHAPES[0]);
  readonly shapes = SPECTRUM_SHAPES;
  readonly levels = signal(demoLevels(0));
  readonly paletteKey = paletteKey;
  readonly shapeHintKey = shapeHintKey;
  readonly shapeKey = shapeKey;
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly full = computed(this.buildFull.bind(this));
  readonly sources = computed(this.buildSources.bind(this));
  readonly sourceId = computed(this.buildSourceId.bind(this));
  readonly canSubmit = computed(this.buildCanSubmit.bind(this));

  constructor() {
    effect(this.syncOpen.bind(this));
    inject(DestroyRef).onDestroy(this.stopDemo.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  gradientOf(palette: ExporterSpectrumPalette): string {
    return `linear-gradient(90deg, ${palette.color}, ${palette.accent})`;
  }

  pickPalette(palette: ExporterSpectrumPalette): void {
    this.palette.set(palette);
  }

  pickShape(shape: ExporterSpectrumShape): void {
    this.shape.set(shape);
  }

  pickSource(trackId: string): void {
    this.sourceChoice.set(trackId);
  }

  submit(): void {
    const projectId = this.projectId();
    const trackId = this.sourceId();
    if (projectId === null || !trackId || !this.canSubmit()) {
      return;
    }
    const request = { shape: this.shape(), palette: this.palette(), trackId };
    this.exporter.addSpectrum(projectId, request);
    this.close();
    this.showExporter(projectId);
  }

  private buildCanSubmit(): boolean {
    return this.sourceId() !== null && !this.full() && !this.loading();
  }

  private buildFull(): boolean {
    const timeline = this.timeline();
    return timeline !== null && !hasSpectrumRoom(timeline);
  }

  private buildProjectId(): number | null {
    return this.dialogs.projectIdOf('spectrum');
  }

  private buildSourceId(): string | null {
    const sources = this.sources();
    const chosen = sources.find(this.isChosen.bind(this));
    return (chosen ?? sources[0])?.value ?? null;
  }

  private buildSources(): ExporterOption<string>[] {
    const timeline = this.timeline();
    return timeline ? spectrumSources(timeline) : [];
  }

  private buildTimeline(): ExporterTimeline | null {
    const projectId = this.projectId();
    return projectId === null ? null : this.exporter.timelineOf(projectId);
  }

  private isChosen(source: ExporterOption<string>): boolean {
    return source.value === this.sourceChoice();
  }

  private openFor(projectId: number | null): void {
    this.stopDemo();
    this.sourceChoice.set(null);
    if (projectId !== null) {
      this.exporter.pause(projectId);
      void this.exporter.ensureLoaded(projectId);
      this.startDemo();
    }
  }

  private showExporter(projectId: number): void {
    const project = this.projects.projectById(projectId);
    if (project) {
      this.tabs.openModule(project.id, project.name, 'exporter');
    }
  }

  private startDemo(): void {
    if (!globalThis.matchMedia(REDUCED_MOTION).matches) {
      this.demoTimer = setInterval(this.tickDemo.bind(this), DEMO_TICK_MS);
    }
  }

  private stopDemo(): void {
    clearInterval(this.demoTimer);
  }

  private syncOpen(): void {
    const projectId = this.projectId();
    untracked(this.openFor.bind(this, projectId));
  }

  private tickDemo(): void {
    this.levels.set(demoLevels(performance.now() / SECOND));
  }
}
