import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { projectTabId } from '@layout/layout.models';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary, ProjectTemplateId } from '@services/models/project.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { ProjectThumb } from '../_components/thumb.component';
import { ProjectLabels } from '../project.labels';
import { ProjectStatus, ProjectTemplateCount } from '../project.models';
import { ProjectService } from '../project.service';
import { ProjectManagementModules } from './modules.component';

function compareExplorerProjects(a: ProjectSummary, b: ProjectSummary): number {
  return (
    Number(a.archived) - Number(b.archived) ||
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-project-management-explorer',
  imports: [Icon, Picker, CoreModule, ProjectManagementModules, ProjectThumb],
  templateUrl: './explorer.component.html',
  host: { 'data-testid': 'project-management-explorer', class: 'contents' },
})
export class ProjectManagementExplorer {
  readonly projects = inject(ProjectService);
  readonly labels = inject(ProjectLabels);
  readonly tabs = inject(TabsService);
  private readonly languageService = inject(LanguageService);
  readonly templateOptions = computed(this.buildTemplateOptions.bind(this));
  readonly shown = computed(this.buildShown.bind(this));

  constructor() {
    void this.projects.ensureLoaded();
  }

  statusKey(status: ProjectStatus): LanguageKey {
    return `project.status.${status}`;
  }

  selectedTemplate(): ProjectTemplateId | '' {
    return this.projects.filters().templates[0] ?? '';
  }

  setTemplateFilter(value: string): void {
    this.projects.setTemplateFilter(value === '' ? null : (value as ProjectTemplateId));
  }

  isStatusOn(status: ProjectStatus): boolean {
    return this.projects.filters().status.includes(status);
  }

  isExpanded(project: ProjectSummary): boolean {
    return this.projects.isExpanded(this.projectRootKey(project));
  }

  isSelected(project: ProjectSummary): boolean {
    return this.projects.selectedId() === project.id;
  }

  isActive(project: ProjectSummary): boolean {
    return this.tabs.isActive(projectTabId(project.id));
  }

  toggle(project: ProjectSummary): void {
    this.projects.toggleExpanded(this.projectRootKey(project));
  }

  toggleFromChevron(project: ProjectSummary, event: Event): void {
    event.stopPropagation();
    this.toggle(project);
  }

  select(project: ProjectSummary): void {
    this.projects.selectOnly(project.id);
  }

  open(project: ProjectSummary): void {
    this.projects.selectOnly(project.id);
    void this.openProject(project);
  }

  openCatalog(): void {
    this.tabs.openProjects();
  }

  onKeydown(project: ProjectSummary, event: KeyboardEvent): void {
    if (event.key === 'ArrowRight' && !this.isExpanded(project)) {
      event.preventDefault();
      this.toggle(project);
    }
    if (event.key === 'ArrowLeft' && this.isExpanded(project)) {
      event.preventDefault();
      this.toggle(project);
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this.open(project);
    }
  }

  private projectRootKey(project: ProjectSummary): string {
    return `${project.id}:`;
  }

  private buildShown(): ProjectSummary[] {
    return [...this.projects.projects()].sort(compareExplorerProjects);
  }

  private async openProject(project: ProjectSummary): Promise<void> {
    const opened = await this.projects.open(project.id);
    this.tabs.openProject(opened.id, opened.name, this.labels.iconOf(opened.template));
  }

  private buildTemplateOptions(): PickerOption[] {
    const all = this.languageService.translate('project.explorer.filters.allTemplates');
    const total = this.projects.totals().projects;
    const counts = this.projects.templateCounts().map(this.templateOption.bind(this));
    return [{ value: '', label: `${all} (${total})` }, ...counts];
  }

  private templateOption(entry: ProjectTemplateCount): PickerOption {
    const label = this.languageService.translate(this.labels.templateKey(entry.template));
    return { value: entry.template, label: `${label} (${entry.count})` };
  }
}
