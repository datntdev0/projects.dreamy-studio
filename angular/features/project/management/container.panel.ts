import { ChangeDetectionStrategy, Component, HostListener, inject } from '@angular/core';
import { Datatable, DatatableAction, DatatableCell, DatatableColumn } from '@components/datatable';
import { Icon } from '@components/icon';
import { TabsService } from '@layout/tabs.service';
import { ProjectSummary, ProjectTemplateId } from '@services/models/project.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue, isDeleteShortcut, isModalOpen } from '@shared/utils/dom';

import { ProjectThumb } from '../_components/thumb.component';
import { ProjectConfirmService } from '../project.confirm.service';
import { ProjectDialogsService } from '../project.dialogs.service';
import { ProjectLabels } from '../project.labels';
import { ProjectStatus } from '../project.models';
import { ProjectViewMode } from '../project.models';
import { ProjectService } from '../project.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-project-management-panel',
  imports: [Datatable, DatatableCell, Icon, CoreModule, ProjectThumb],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'project-management-panel', class: 'contents' },
})
export class ProjectManagementPanel {
  private readonly tabs = inject(TabsService);
  readonly projects = inject(ProjectService);
  readonly labels = inject(ProjectLabels);
  readonly dialogs = inject(ProjectDialogsService);
  private readonly confirms = inject(ProjectConfirmService);
  private readonly languageService = inject(LanguageService);

  readonly tableRowClass = (row: object): Record<string, boolean> => ({
    'is-selected': this.isSelected(this.projectOf(row).id),
    'is-muted': this.projectOf(row).archived,
  });

  readonly tableActions = (row: object): DatatableAction[] => [
    {
      key: 'archive',
      label: this.languageService.translate(
        this.projectOf(row).archived ? 'project.action.unarchive' : 'project.action.archive',
      ),
      icon: 'archive',
      handler: this.archiveRow.bind(this),
    },
    {
      key: 'delete',
      label: this.languageService.translate('common.delete'),
      icon: 'trash',
      danger: true,
      handler: this.removeRow.bind(this),
    },
  ];

  get tableColumns(): DatatableColumn[] {
    return [
      { key: 'name', label: this.languageService.translate('common.project'), ellipsis: true },
      { key: 'type', label: this.languageService.translate('common.type'), width: '160px' },
      { key: 'updated', label: this.languageService.translate('common.updated'), width: '128px' },
    ];
  }

  constructor() {
    void this.projects.ensureLoaded();
  }

  onQuery(event: Event): void {
    this.projects.setQuery(fieldValue(event));
  }

  isViewActive(view: ProjectViewMode): boolean {
    return this.projects.view() === view;
  }

  setView(view: ProjectViewMode): void {
    this.projects.setView(view);
  }

  templateKey(id: ProjectTemplateId): LanguageKey {
    return this.labels.templateKey(id);
  }

  statusKey(status: ProjectStatus): LanguageKey {
    return `project.status.${status}`;
  }

  isSelected(id: number): boolean {
    return this.projects.selectedId() === id;
  }

  select(project: ProjectSummary, event: Event): void {
    const second = event instanceof MouseEvent && event.detail >= 2;
    if (!second && this.isSelected(project.id)) {
      this.projects.clearSelection();
      return;
    }
    this.projects.selectOnly(project.id);
  }

  open(project: ProjectSummary): void {
    void this.openProject(project);
  }

  onKeydown(project: ProjectSummary, event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.open(project);
    }
    if (event.key === ' ') {
      event.preventDefault();
      this.select(project, event);
    }
  }

  projectOf(row: object): ProjectSummary {
    return row as ProjectSummary;
  }

  archiveRow(row: object): void {
    void this.confirms.toggleArchived(this.projectOf(row));
  }

  removeRow(row: object): void {
    this.confirms.deleteProjects([this.projectOf(row).id]);
  }

  openCreate(): void {
    this.dialogs.openCreate();
  }

  toggleTemplate(template: ProjectTemplateId): void {
    this.projects.toggleTemplateFilter(template);
  }

  toggleStatus(status: ProjectStatus): void {
    this.projects.toggleStatusFilter(status);
  }

  clearFilters(): void {
    this.projects.clearQueryAndFilters();
  }

  @HostListener('document:keydown', ['$event'])
  onDeleteKey(event: KeyboardEvent): void {
    const id = this.projects.selectedId();
    if (!isDeleteShortcut(event) || id === null || this.isModalOpen()) {
      return;
    }
    this.confirms.deleteProjects([id]);
  }

  private isModalOpen(): boolean {
    return this.dialogs.createOpen() || isModalOpen();
  }

  private async openProject(project: ProjectSummary): Promise<void> {
    this.projects.selectOnly(project.id);
    const opened = await this.projects.open(project.id);
    this.tabs.openProject(opened.id, opened.name, this.labels.iconOf(opened.template));
  }
}
