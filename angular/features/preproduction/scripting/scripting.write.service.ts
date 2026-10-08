import { inject, Injectable, signal } from '@angular/core';
import { ChapterRow } from '@services/models/novel.models';
import { PipelineEvent, PipelineSnapshot } from '@services/models/pipeline.models';
import { trackPipeline, withoutPipeline, withStarted } from '@services/models/pipeline.models';
import { toProjectError } from '@services/models/project.models';
import { PipelineContextService } from '@services/pipeline-context.service';
import { PipelineStoreService } from '@services/pipeline-store.service';
import { ProjectContextService } from '@services/project-context.service';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastTone } from '@shared/toast/toast.models';
import { ToastService } from '@shared/toast/toast.service';

import { ScriptWriteDraft } from './scripting.models';
import { ScriptingService } from './scripting.service';
import { writeRequestOf } from './scripting.write.rules';

function isSamePipeline(id: number, pipeline: PipelineSnapshot): boolean {
  return pipeline.id === id;
}

@Injectable({ providedIn: 'root' })
export class ScriptingWriteService {
  private readonly store = inject(PipelineStoreService);
  private readonly projects = inject(ProjectContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly toasts = inject(ToastService);
  private readonly languageService = inject(LanguageService);
  private readonly scripting = inject(ScriptingService);
  private readonly pipelines = signal<PipelineSnapshot[]>([]);
  private readonly finishedIds = new Set<number>();

  readonly running = this.pipelines.asReadonly();

  constructor() {
    inject(PipelineContextService).register(this.running);
    watchWorkspacePath(this.workspace.current, this.clear.bind(this));
  }

  async start(projectId: number, draft: ScriptWriteDraft, rows: ChapterRow[]): Promise<boolean> {
    try {
      const snapshot = await this.store.start(
        writeRequestOf(projectId, draft, rows, this.unitTitles(projectId)),
        this.handleEvent.bind(this, projectId),
      );
      this.trackStarted(snapshot);
      this.toast('scripting.write.started', { count: rows.length }, 'success');
      return true;
    } catch (cause) {
      this.toast('common.errorGeneric', { detail: toProjectError(cause).detail }, 'danger');
      return false;
    }
  }

  private unitTitles(projectId: number): Record<string, string> {
    const titles: Record<string, string> = {};
    for (const chapter of this.scripting.projectChapters(projectId)) {
      titles[chapter.id] = chapter.title;
    }
    return titles;
  }

  private trackStarted(snapshot: PipelineSnapshot): void {
    const known = this.pipelines().some(isSamePipeline.bind(null, snapshot.id));
    if (!known && !this.finishedIds.has(snapshot.id)) {
      this.pipelines.set(withStarted(this.pipelines(), snapshot));
    }
  }

  private handleEvent(projectId: number, event: PipelineEvent): void {
    if (event.type === 'finished') {
      void this.finish(projectId, event.pipeline);
      return;
    }
    if (event.type === 'started' && this.finishedIds.has(event.pipeline.id)) {
      return;
    }
    this.pipelines.set(trackPipeline(this.pipelines(), event));
  }

  private async finish(projectId: number, pipeline: PipelineSnapshot): Promise<void> {
    this.finishedIds.add(pipeline.id);
    this.pipelines.set(withoutPipeline(this.pipelines(), pipeline.id));
    await this.projects.refreshModules(projectId);
    this.announce(projectId, pipeline);
  }

  private announce(projectId: number, pipeline: PipelineSnapshot): void {
    const name = this.projects.projectById(projectId)?.name ?? '';
    if (pipeline.failed > 0) {
      this.toast('scripting.write.failed', { name, count: pipeline.failed }, 'warning');
    } else if (pipeline.status === 'cancelled') {
      this.toast('scripting.write.cancelled', { name }, 'info');
    } else {
      this.toast('scripting.write.done', { name }, 'success');
    }
  }

  private toast(key: LanguageKey, params: LanguageParams, tone: ToastTone): void {
    this.toasts.show(this.languageService.translate(key, params), tone);
  }

  private clear(): void {
    this.pipelines.set([]);
    this.finishedIds.clear();
  }
}
