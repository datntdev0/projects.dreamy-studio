import { inject, signal } from '@angular/core';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastTone } from '@shared/toast/toast.models';
import { ToastService } from '@shared/toast/toast.service';

import { PipelineEvent, PipelineSnapshot, PipelineStartRequest } from './models/pipeline.models';
import { trackPipeline, withoutPipeline, withStarted } from './models/pipeline.models';
import { toProjectError } from './models/project.models';
import { PipelineContextService } from './pipeline-context.service';
import { PipelineStoreService } from './pipeline-store.service';
import { ProjectContextService } from './project-context.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

export interface PipelineRunMessages {
  started: LanguageKey;
  done: LanguageKey;
  failed: LanguageKey;
  cancelled: LanguageKey;
}

export type PipelineFinishHook = (projectId: number) => Promise<void>;

function isSamePipeline(id: number, pipeline: PipelineSnapshot): boolean {
  return pipeline.id === id;
}

function ignoreFinish(): Promise<void> {
  return Promise.resolve();
}

export class ProjectPipelineRuns {
  private readonly store = inject(PipelineStoreService);
  private readonly projects = inject(ProjectContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly toasts = inject(ToastService);
  private readonly languageService = inject(LanguageService);
  private readonly pipelines = signal<PipelineSnapshot[]>([]);
  private readonly finishedIds = new Set<number>();
  private readonly messages: PipelineRunMessages;
  private readonly onFinish: PipelineFinishHook;

  readonly running = this.pipelines.asReadonly();

  constructor(messages: PipelineRunMessages, onFinish: PipelineFinishHook = ignoreFinish) {
    this.messages = messages;
    this.onFinish = onFinish;
    inject(PipelineContextService).register(this.running);
    watchWorkspacePath(this.workspace.current, this.clear.bind(this));
  }

  async start(projectId: number, request: PipelineStartRequest, count: number): Promise<boolean> {
    try {
      const snapshot = await this.store.start(request, this.handleEvent.bind(this, projectId));
      this.trackStarted(snapshot);
      this.toast(this.messages.started, { count }, 'success');
      return true;
    } catch (cause) {
      this.toast('common.errorGeneric', { detail: toProjectError(cause).detail }, 'danger');
      return false;
    }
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
    await Promise.all([this.projects.refreshModules(projectId), this.onFinish(projectId)]);
    this.announce(projectId, pipeline);
  }

  private announce(projectId: number, pipeline: PipelineSnapshot): void {
    const name = this.projects.projectById(projectId)?.name ?? '';
    if (pipeline.failed > 0) {
      this.toast(this.messages.failed, { name, count: pipeline.failed }, 'warning');
    } else if (pipeline.status === 'cancelled') {
      this.toast(this.messages.cancelled, { name }, 'info');
    } else {
      this.toast(this.messages.done, { name }, 'success');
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
