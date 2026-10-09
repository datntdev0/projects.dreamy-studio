import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { ProjectLabels } from '@features/project/project.labels';
import { projectModule, templateKey } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';

import { StorybookContext } from '../storybook.models';
import { missingBeats } from '../storybook.rules';
import { StorybookService } from '../storybook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-toolbar',
  host: { 'data-testid': 'storybook-book-toolbar', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './toolbar.component.html',
})
export class StorybookBookToolbar {
  private readonly storybook = inject(StorybookService);
  private readonly projects = inject(ProjectContextService);
  private readonly projectLabels = inject(ProjectLabels);
  private readonly tabs = inject(TabsService);

  readonly ctx = input.required<StorybookContext>();
  readonly project = computed(this.findProject.bind(this));
  readonly templateKey = templateKey;
  readonly moduleLabel = projectModule('storybook').labelKey;
  readonly missing = computed(this.buildMissing.bind(this));

  back(): void {
    const project = this.project();
    if (project) {
      this.projects.selectOnly(project.id);
      this.tabs.openProject(project.id, project.name, this.projectLabels.iconOf(project.template));
    }
  }

  reload(): void {
    this.storybook.reload(this.ctx().projectId);
  }

  renderMissing(): void {
    this.storybook.renderMissing(this.ctx());
  }

  openPipelines(): void {
    this.tabs.openPipelines();
  }

  private buildMissing(): number {
    const chapter = this.ctx().chapter;
    return chapter ? missingBeats(chapter).length : 0;
  }

  private findProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.ctx().projectId);
  }
}
