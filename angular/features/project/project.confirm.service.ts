import { inject, Injectable } from '@angular/core';
import { LookbookService } from '@features/preproduction/lookbook/lookbook.service';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary } from '@services/models/project.models';
import { toProjectError } from '@services/models/project.models';
import { PipelineContextService } from '@services/pipeline-context.service';
import { ExporterContextService } from '@services/postproduction-exporter-context.service';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { AudiobookContextService } from '@services/production-audiobook-context.service';
import { StorybookContextService } from '@services/production-storybook-context.service';
import { DialogItem } from '@shared/dialogs/dialog.models';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { pickByIds } from '@shared/utils/collection';

import { ProjectLabels } from './project.labels';
import { copyName } from './project.rules';
import { ProjectService } from './project.service';

const ITEM_LIMIT = 8;

interface ClearSpec {
  title: LanguageKey;
  message: LanguageKey;
  warning: LanguageKey;
  done: LanguageKey;
  working: boolean;
  run: () => Promise<void>;
}

@Injectable({ providedIn: 'root' })
export class ProjectConfirmService {
  private readonly dialogs = inject(DialogService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly tabs = inject(TabsService);
  private readonly projects = inject(ProjectService);
  private readonly labels = inject(ProjectLabels);
  private readonly lookbook = inject(LookbookService);
  private readonly pipelines = inject(PipelineContextService);
  private readonly scripting = inject(ScriptingContextService);
  private readonly audiobook = inject(AudiobookContextService);
  private readonly storybook = inject(StorybookContextService);
  private readonly exporter = inject(ExporterContextService);

  async duplicateProject(project: ProjectSummary): Promise<ProjectSummary | null> {
    if (this.hasRunningPipeline(project.id)) {
      this.toasts.show(this.languageService.translate('project.duplicate.working'), 'warning');
      return null;
    }
    const name = copyName(
      this.copyLabel.bind(this, project.name),
      this.projects.isDuplicateName.bind(this.projects),
    );
    try {
      const copy = await this.projects.duplicate(project.id, name);
      this.toasts.show(this.languageService.translate('project.duplicate.toast', { name }));
      return copy;
    } catch (cause) {
      this.toasts.show(this.failure(cause).message, 'danger');
      return null;
    }
  }

  deleteProjects(ids: number[]): Promise<boolean> {
    const rows = pickByIds(this.projects.projects(), ids);
    if (rows.length === 0) {
      return Promise.resolve(false);
    }
    const one = rows.length === 1;
    const hidden = Math.max(0, rows.length - ITEM_LIMIT);
    return this.dialogs.ask({
      title: this.languageService.translate(
        one ? 'project.view.deleteTitle' : 'project.delete.title.other',
        { count: rows.length },
      ),
      eyebrow: this.languageService.translate('project.cap'),
      closeLabel: this.languageService.translate('project.delete.close'),
      items: rows.map(this.toItem.bind(this)),
      itemLimit: ITEM_LIMIT,
      moreLabel:
        hidden > 0
          ? this.languageService.translate('project.delete.more', { count: hidden })
          : undefined,
      warning: this.languageService.translate('project.delete.warning'),
      note: this.languageService.translate('project.delete.note'),
      acknowledge: this.languageService.translate(
        one ? 'project.delete.confirmNote.one' : 'project.delete.confirmNote.other',
        { count: rows.length },
      ),
      confirmLabel:
        this.languageService.translate('common.delete') + (one ? '' : ` ${rows.length}`),
      confirmIcon: 'trash',
      onConfirm: this.removeProjects.bind(this, rows),
    });
  }

  deleteLookbook(projectId: number): Promise<boolean> {
    return this.askClear(projectId, {
      title: 'project.deleteLookbook.title',
      message: 'project.deleteLookbook.message',
      warning: 'project.deleteLookbook.warning',
      done: 'project.deleteLookbook.done',
      working: false,
      run: this.lookbook.clear.bind(this.lookbook, projectId),
    });
  }

  deleteScripting(projectId: number): Promise<boolean> {
    return this.askClear(projectId, {
      title: 'project.deleteScripting.title',
      message: 'project.deleteScripting.message',
      warning: 'project.deleteScripting.warning',
      done: 'project.deleteScripting.done',
      working: this.hasRunningPipeline(projectId),
      run: this.removeScripting.bind(this, projectId),
    });
  }

  deleteAudiobook(projectId: number): Promise<boolean> {
    return this.askClear(projectId, {
      title: 'project.deleteAudiobook.title',
      message: 'project.deleteAudiobook.message',
      warning: 'project.deleteAudiobook.warning',
      done: 'project.deleteAudiobook.done',
      working: this.hasRunningPipeline(projectId),
      run: this.removeAudiobook.bind(this, projectId),
    });
  }

  deleteStorybook(projectId: number): Promise<boolean> {
    return this.askClear(projectId, {
      title: 'project.deleteStorybook.title',
      message: 'project.deleteStorybook.message',
      warning: 'project.deleteStorybook.warning',
      done: 'project.deleteStorybook.done',
      working: this.hasRunningPipeline(projectId),
      run: this.storybook.delete.bind(this.storybook, projectId),
    });
  }

  cleanupExporter(projectId: number): Promise<boolean> {
    return this.askClear(projectId, {
      title: 'project.cleanupExporter.title',
      message: 'project.cleanupExporter.message',
      warning: 'project.cleanupExporter.warning',
      done: 'project.cleanupExporter.done',
      working: this.exporter.isRendering(projectId),
      run: this.exporter.cleanup.bind(this.exporter, projectId),
    });
  }

  private askClear(projectId: number, spec: ClearSpec): Promise<boolean> {
    const project = this.projects.projectById(projectId);
    if (!project) {
      return Promise.resolve(false);
    }
    if (spec.working) {
      this.toasts.show(this.languageService.translate('project.clear.working'), 'warning');
      return Promise.resolve(false);
    }
    const name = project.name;
    return this.dialogs.ask({
      title: this.languageService.translate(spec.title),
      eyebrow: this.languageService.translate('project.cap'),
      message: this.languageService.translate(spec.message, { name }),
      warning: this.languageService.translate(spec.warning),
      confirmLabel: this.languageService.translate(spec.title),
      confirmIcon: 'trash',
      cancelLabel: this.languageService.translate('common.cancel'),
      closeLabel: this.languageService.translate('common.closeEsc'),
      tone: 'danger',
      onConfirm: this.runClear.bind(this, spec, name),
    });
  }

  private copyLabel(name: string, index: number): string {
    const key = index === 1 ? 'project.duplicate.name' : 'project.duplicate.nameNumbered';
    return this.languageService.translate(key, { name, count: index });
  }

  private hasRunningPipeline(projectId: number): boolean {
    return this.pipelines.running().some((pipeline) => pipeline.projectId === projectId);
  }

  private async removeScripting(projectId: number): Promise<void> {
    await this.scripting.delete(projectId);
    await this.storybook.reload(projectId);
  }

  private async removeAudiobook(projectId: number): Promise<void> {
    await this.audiobook.delete(projectId);
    await this.storybook.reload(projectId);
  }

  private async runClear(spec: ClearSpec, name: string): Promise<void> {
    try {
      await spec.run();
    } catch (cause) {
      throw this.failure(cause);
    }
    this.toasts.show(this.languageService.translate(spec.done, { name }));
  }

  private failure(cause: unknown): Error {
    return new Error(
      this.languageService.translate('common.errorGeneric', {
        detail: toProjectError(cause).detail,
      }),
    );
  }

  private toItem(project: ProjectSummary): DialogItem {
    const template = this.languageService.translate(`project.template.${project.template}`);
    this.projects.ensureCover(project.id);
    return {
      name: project.name,
      meta: `${template} · ${this.labels.pathOf(project)}`,
      image: this.projects.coverUrl.bind(this.projects, project.id),
    };
  }

  async toggleArchived(project: ProjectSummary): Promise<void> {
    try {
      await this.projects.setArchived([project.id], !project.archived);
    } catch (cause) {
      const detail = toProjectError(cause).detail;
      this.toasts.show(this.languageService.translate('common.errorGeneric', { detail }), 'danger');
    }
  }

  private async removeProjects(rows: ProjectSummary[]): Promise<void> {
    const ids = rows.map((project) => project.id);
    try {
      await this.projects.remove(ids);
      this.tabs.closeProjects(ids);
    } catch (cause) {
      throw this.failure(cause);
    }
    const key = rows.length === 1 ? 'project.delete.toast.one' : 'project.delete.toast.other';
    this.toasts.show(
      this.languageService.translate(key, { name: rows[0].name, count: rows.length }),
    );
  }
}
