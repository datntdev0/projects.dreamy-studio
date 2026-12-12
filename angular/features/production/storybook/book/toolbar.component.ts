import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { ProjectLabels } from '@features/project/project.labels';
import { projectModule, templateKey } from '@features/project/project.rules';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary } from '@services/models/project.models';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { StorybookContext } from '../storybook.models';
import { missingBeats, STORYBOOK_ENGINES } from '../storybook.rules';
import { StorybookService } from '../storybook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-book-toolbar',
  host: { 'data-testid': 'storybook-book-toolbar', class: 'contents' },
  imports: [Icon, Picker, CoreModule],
  templateUrl: './toolbar.component.html',
})
export class StorybookBookToolbar {
  private readonly storybook = inject(StorybookService);
  private readonly projects = inject(ProjectContextService);
  private readonly projectLabels = inject(ProjectLabels);
  private readonly tabs = inject(TabsService);
  private readonly language = inject(LanguageService);

  readonly ctx = input.required<StorybookContext>();
  readonly project = computed(this.findProject.bind(this));
  readonly templateKey = templateKey;
  readonly moduleLabel = projectModule('storybook').labelKey;
  readonly engineOptions = computed(this.buildEngineOptions.bind(this));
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

  changeEngine(value: string): void {
    const engine = STORYBOOK_ENGINES.find((item) => item.id === value);
    if (engine) {
      this.storybook.setEngine(engine.id);
    }
  }

  renderMissing(): void {
    this.storybook.renderMissing(this.ctx());
  }

  openWorkflows(): void {
    this.tabs.openWorkflows();
  }

  private buildEngineOptions(): PickerOption[] {
    return STORYBOOK_ENGINES.map((engine) => ({
      value: engine.id,
      label: this.language.translate(engine.labelKey),
    }));
  }

  private buildMissing(): number {
    const chapter = this.ctx().chapter;
    return chapter ? missingBeats(chapter).length : 0;
  }

  private findProject(): ProjectSummary | undefined {
    return this.projects.projectById(this.ctx().projectId);
  }
}
