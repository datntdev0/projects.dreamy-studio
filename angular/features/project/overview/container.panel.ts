import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary } from '@services/models/project.models';
import { toProjectError } from '@services/models/project.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { ProjectLabels } from '../project.labels';
import { ProjectService } from '../project.service';
import { ProjectOverviewDashboard } from './dashboard.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-project-overview-panel',
  imports: [Icon, CoreModule, ProjectOverviewDashboard],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'project-overview-panel' },
})
export class ProjectOverviewPanel {
  private readonly projects = inject(ProjectService);
  private readonly tabs = inject(TabsService);
  readonly labels = inject(ProjectLabels);
  private readonly toasts = inject(ToastService);
  private readonly languageService = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly project = computed(this.findProject.bind(this));
  readonly missing = signal(false);
  private readonly openedIds = new Set<number>();

  constructor() {
    effect(this.syncProject.bind(this));
  }

  backToCatalog(): void {
    this.tabs.openProjects();
  }

  private findProject(): ProjectSummary | null {
    return this.projects.projectById(this.projectId()) ?? null;
  }

  private syncProject(): void {
    const id = this.projectId();
    const project = this.projects.projectById(id);
    if (this.projects.loaded() && project === undefined) {
      this.missing.set(true);
      this.tabs.closeProject(id);
      return;
    }
    if (project && !this.openedIds.has(id)) {
      this.openedIds.add(id);
      void this.touchProject(id);
    }
  }

  private async touchProject(id: number): Promise<void> {
    try {
      await this.projects.open(id);
    } catch (cause) {
      this.missing.set(true);
      this.tabs.closeProject(id);
      this.fail(cause);
    }
  }

  private fail(cause: unknown): void {
    const detail = toProjectError(cause).detail;
    this.toasts.show(this.languageService.translate('common.errorGeneric', { detail }), 'danger');
  }
}
