import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { ProjectLabels } from '@features/project/project.labels';
import { projectModule, templateKey } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { EncoderTimeline } from '@services/models/encoder.models';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { isFieldTarget } from '@shared/utils/dom';

import { EncoderDialogsService } from '../encoder.dialogs.service';
import { shortTime, timelineDuration } from '../encoder.rules';
import { EncoderService } from '../encoder.service';
import { EncoderEditorBin } from './bin.component';
import { EncoderEditorMonitor } from './monitor.component';
import { EncoderEditorTimeline } from './timeline.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-editor-panel',
  host: { 'data-testid': 'encoder-editor-panel', class: 'contents' },
  imports: [Icon, CoreModule, EncoderEditorBin, EncoderEditorMonitor, EncoderEditorTimeline],
  templateUrl: './container.panel.html',
})
export class EncoderEditorPanel {
  private readonly encoder = inject(EncoderService);
  private readonly dialogs = inject(EncoderDialogsService);
  private readonly projects = inject(ProjectContextService);
  private readonly tabs = inject(TabsService);
  private readonly projectLabels = inject(ProjectLabels);

  readonly projectId = input.required<number>();
  readonly project = computed(this.buildProject.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly loaded = computed(this.buildLoaded.bind(this));
  readonly duration = computed(this.buildDuration.bind(this));
  readonly activeRenders = computed(this.buildActiveRenders.bind(this));
  readonly loading = this.encoder.loading;
  readonly binWidth = this.encoder.binWidth;
  readonly timelineHeight = this.encoder.timelineHeight;
  readonly templateKey = templateKey;
  readonly moduleLabel = projectModule('video').labelKey;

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
    this.encoder.pause(this.projectId());
    this.dialogs.openExport(this.projectId());
  }

  openAssemble(): void {
    this.encoder.pause(this.projectId());
    this.dialogs.openAssemble(this.projectId());
  }

  createEmpty(): void {
    void this.encoder.createEmpty(this.projectId());
  }

  showRenders(): void {
    this.encoder.showRenders();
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
    const encoder = this.encoder;
    const redo = encoder.redo.bind(encoder, id);
    const shortcuts: Record<string, () => void> = {
      z: event.shiftKey ? redo : encoder.undo.bind(encoder, id),
      y: redo,
    };
    return shortcuts[event.key.toLowerCase()] ?? null;
  }

  private commandFor(event: KeyboardEvent): (() => void) | null {
    const id = this.projectId();
    const encoder = this.encoder;
    const commands: Record<string, () => void> = {
      ' ': encoder.togglePlay.bind(encoder, id),
      k: encoder.togglePlay.bind(encoder, id),
      s: encoder.splitAtPlayhead.bind(encoder, id),
      i: encoder.markIn.bind(encoder, id),
      o: encoder.markOut.bind(encoder, id),
      arrowleft: encoder.stepFrames.bind(encoder, id, event.shiftKey ? -10 : -1),
      arrowright: encoder.stepFrames.bind(encoder, id, event.shiftKey ? 10 : 1),
      home: encoder.seekEdge.bind(encoder, id, false),
      end: encoder.seekEdge.bind(encoder, id, true),
      delete: encoder.deleteSelected.bind(encoder, id, event.shiftKey),
      backspace: encoder.deleteSelected.bind(encoder, id, event.shiftKey),
      '=': encoder.zoomBy.bind(encoder, id, 1),
      '+': encoder.zoomBy.bind(encoder, id, 1),
      '-': encoder.zoomBy.bind(encoder, id, -1),
      escape: encoder.select.bind(encoder, id, null),
      v: encoder.patchView.bind(encoder, id, { tool: 'select' }),
      c: encoder.patchView.bind(encoder, id, { tool: 'razor' }),
    };
    return commands[event.key.toLowerCase()] ?? null;
  }

  private buildProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.projectId());
  }

  private buildTimeline(): EncoderTimeline | null {
    return this.encoder.timelineOf(this.projectId());
  }

  private buildLoaded(): boolean {
    return this.encoder.isLoaded(this.projectId());
  }

  private buildDuration(): string {
    const timeline = this.timeline();
    return timeline ? shortTime(timelineDuration(timeline)) : '0:00';
  }

  private buildActiveRenders(): number {
    let count = 0;
    for (const render of this.encoder.rendersOf(this.projectId())) {
      count += render.status === 'running' || render.status === 'queued' ? 1 : 0;
    }
    return count;
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(this.load.bind(this, projectId));
  }

  private load(projectId: number): void {
    void this.projects.ensureLoaded();
    void this.encoder.ensureLoaded(projectId);
  }
}
