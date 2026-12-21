import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { ProjectLabels } from '@features/project/project.labels';
import { moduleLabelKey, templateKey } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { ExporterTimeline } from '@services/models/exporter.models';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { isFieldTarget } from '@shared/utils/dom';

import { ExporterDialogsService } from '../exporter.dialogs.service';
import { episodeCode, isSplit } from '../exporter.episodes.rules';
import { shortTime, timelineDuration } from '../exporter.rules';
import { ExporterService } from '../exporter.service';
import { ExporterEditorBin } from './bin.component';
import { ExporterEditorEpisodes } from './episodes.component';
import { ExporterEditorMonitor } from './monitor.component';
import { ExporterEditorTimeline } from './timeline.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-panel',
  host: { 'data-testid': 'exporter-editor-panel', class: 'contents' },
  imports: [
    Icon,
    CoreModule,
    ExporterEditorBin,
    ExporterEditorEpisodes,
    ExporterEditorMonitor,
    ExporterEditorTimeline,
  ],
  templateUrl: './container.panel.html',
})
export class ExporterEditorPanel {
  private readonly exporter = inject(ExporterService);
  private readonly dialogs = inject(ExporterDialogsService);
  private readonly projects = inject(ProjectContextService);
  private readonly tabs = inject(TabsService);
  private readonly projectLabels = inject(ProjectLabels);
  private readonly language = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly project = computed(this.buildProject.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly loaded = computed(this.buildLoaded.bind(this));
  readonly duration = computed(this.buildDuration.bind(this));
  readonly episodeLabel = computed(this.buildEpisodeLabel.bind(this));
  readonly emptyTitle = computed(this.buildEmptyTitle.bind(this));
  readonly emptyDescription = computed(this.buildEmptyDescription.bind(this));
  readonly loading = this.exporter.loading;
  readonly binWidth = this.exporter.binWidth;
  readonly timelineHeight = this.exporter.timelineHeight;
  readonly templateKey = templateKey;
  readonly moduleLabel = moduleLabelKey('exporter');

  constructor() {
    effect(this.ensureData.bind(this));
  }

  back(): void {
    const project = this.project();
    if (project) {
      this.projects.selectOnly(project.id);
      this.tabs.openProject(project.id, project.name, this.projectLabels.iconOf(project.template));
    }
  }

  openExport(): void {
    this.exporter.pause(this.projectId());
    this.dialogs.openExport(this.projectId());
  }

  openAssemble(): void {
    this.exporter.pause(this.projectId());
    this.dialogs.openAssemble(this.projectId());
  }

  createEmpty(): void {
    void this.exporter.createEmpty(this.projectId());
  }

  onKeyDown(event: KeyboardEvent): void {
    if (isFieldTarget(event.target) || event.altKey) {
      return;
    }
    const modified = event.ctrlKey || event.metaKey;
    const command = modified ? this.shortcutFor(event) : this.commandFor(event);
    if (command) {
      event.preventDefault();
      command();
    }
  }

  private shortcutFor(event: KeyboardEvent): (() => void) | null {
    const id = this.projectId();
    const exporter = this.exporter;
    const redo = exporter.redo.bind(exporter, id);
    const shortcuts: Record<string, () => void> = {
      z: event.shiftKey ? redo : exporter.undo.bind(exporter, id),
      y: redo,
    };
    return shortcuts[event.key.toLowerCase()] ?? null;
  }

  private commandFor(event: KeyboardEvent): (() => void) | null {
    const id = this.projectId();
    const exporter = this.exporter;
    const commands: Record<string, () => void> = {
      ' ': exporter.togglePlay.bind(exporter, id),
      k: exporter.togglePlay.bind(exporter, id),
      s: exporter.splitAtPlayhead.bind(exporter, id),
      i: exporter.markIn.bind(exporter, id),
      o: exporter.markOut.bind(exporter, id),
      arrowleft: exporter.stepFrames.bind(exporter, id, event.shiftKey ? -10 : -1),
      arrowright: exporter.stepFrames.bind(exporter, id, event.shiftKey ? 10 : 1),
      home: exporter.seekEdge.bind(exporter, id, false),
      end: exporter.seekEdge.bind(exporter, id, true),
      delete: exporter.deleteSelected.bind(exporter, id, event.shiftKey),
      backspace: exporter.deleteSelected.bind(exporter, id, event.shiftKey),
      '=': exporter.zoomBy.bind(exporter, id, 1),
      '+': exporter.zoomBy.bind(exporter, id, 1),
      '-': exporter.zoomBy.bind(exporter, id, -1),
      escape: exporter.select.bind(exporter, id, null),
      v: exporter.patchView.bind(exporter, id, { tool: 'select' }),
      c: exporter.patchView.bind(exporter, id, { tool: 'razor' }),
      r: exporter.patchView.bind(exporter, id, { tool: 'stretch' }),
    };
    return commands[event.key.toLowerCase()] ?? null;
  }

  private buildProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.projectId());
  }

  private buildTimeline(): ExporterTimeline | null {
    return this.exporter.timelineOf(this.projectId());
  }

  private buildLoaded(): boolean {
    return this.exporter.isLoaded(this.projectId());
  }

  private buildDuration(): string {
    const timeline = this.timeline();
    return timeline ? shortTime(timelineDuration(timeline)) : '0:00';
  }

  private buildEpisodeLabel(): string | null {
    const projectId = this.projectId();
    const episode = this.exporter.activeEpisodeOf(projectId);
    if (!episode || !isSplit(this.exporter.episodeBookOf(projectId)?.plan)) {
      return null;
    }
    const code = episodeCode(episode.no);
    const title =
      episode.title ||
      this.language.translate('exporter.episodes.defaultTitle', { no: episode.no });
    return this.language.translate('exporter.episodes.barLabel', { code, title });
  }

  private buildEmptyTitle(): string {
    const label = this.episodeLabel();
    return label
      ? this.language.translate('exporter.episodes.emptyTitle', { episode: label })
      : this.language.translate('exporter.empty.title');
  }

  private buildEmptyDescription(): string {
    const episode = this.exporter.activeEpisodeOf(this.projectId());
    return this.episodeLabel() && episode
      ? this.language.translate('exporter.episodes.emptyDescription', {
          count: episode.unitIds.length,
        })
      : this.language.translate('exporter.empty.description');
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(this.load.bind(this, projectId));
  }

  private load(projectId: number): void {
    void this.projects.ensureLoaded();
    void this.exporter.ensureLoaded(projectId);
  }
}
