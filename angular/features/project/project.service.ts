import { computed, inject, Injectable, signal } from '@angular/core';
import { ProjectInput, ProjectModuleId } from '@services/models/project.models';
import { ProjectModuleState, ProjectPatch } from '@services/models/project.models';
import { ProjectSummary, ProjectTemplateId } from '@services/models/project.models';
import { ProjectCatalogService } from '@services/project-catalog.service';
import { ProjectContextService } from '@services/project-context.service';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';
import { readStored, writeStored } from '@shared/utils/storage';

import { ProjectFilters, ProjectModule, ProjectModuleRow } from './project.models';
import { ProjectStatus, ProjectStatusCount } from './project.models';
import { ProjectTemplateCount, ProjectViewMode } from './project.models';
import { filterProjects, moduleRows, projectModule, projectStatus } from './project.rules';
import { sortProjects, templateUsesArtStyle } from './project.rules';
import { toggled } from './project.rules';

const VIEW_STORAGE_KEY = 'ds.pj.view';

function readViewMode(): ProjectViewMode {
  return readStored(VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid';
}

function isKnown<T>(known: Set<T>, value: T): boolean {
  return known.has(value);
}

function isExpandedKeyKept(removed: Set<number>, key: string): boolean {
  return !removed.has(Number(key.split(':')[0]));
}

@Injectable({ providedIn: 'root' })
export class ProjectService {
  private readonly context = inject(ProjectContextService);
  private readonly catalog = inject(ProjectCatalogService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly rawTemplates = signal<ProjectTemplateId[]>([]);
  private readonly rawStatuses = signal<ProjectStatus[]>([]);
  private readonly expanded = signal<string[]>([]);

  readonly projects = this.context.projects;
  readonly loaded = this.context.loaded;
  readonly loading = this.context.loading;
  readonly error = this.context.error;
  readonly selectedId = this.context.selectedId;
  readonly totals = this.context.totals;
  readonly view = signal<ProjectViewMode>(readViewMode());
  readonly query = signal('');
  readonly filters = computed(this.buildFilters.bind(this));
  readonly filterActive = computed(this.buildFilterActive.bind(this));
  readonly visible = computed(this.buildVisible.bind(this));
  readonly isEmpty = computed(this.buildIsEmpty.bind(this));
  readonly templateCounts = computed(this.buildTemplateCounts.bind(this));
  readonly statusCounts = computed(this.buildStatusCounts.bind(this));
  readonly expandedKeys = this.expanded.asReadonly();

  constructor() {
    watchWorkspacePath(this.workspace.current, this.resetView.bind(this));
  }

  load(): Promise<void> {
    return this.context.load();
  }

  ensureLoaded(): Promise<void> {
    return this.context.ensureLoaded();
  }

  projectById(id: number): ProjectSummary | undefined {
    return this.context.projectById(id);
  }

  create(input: ProjectInput): Promise<ProjectSummary> {
    return this.context.create(input);
  }

  duplicate(id: number, name: string): Promise<ProjectSummary> {
    return this.context.duplicate(id, name);
  }

  update(id: number, patch: ProjectPatch): Promise<ProjectSummary> {
    return this.context.update(id, patch);
  }

  setArchived(ids: number[], archived: boolean): Promise<void> {
    return this.context.setArchived(ids, archived);
  }

  async remove(ids: number[]): Promise<number> {
    const count = await this.context.remove(ids);
    const removed = new Set(ids);
    this.expanded.set(this.expanded().filter(isExpandedKeyKept.bind(null, removed)));
    return count;
  }

  open(id: number): Promise<ProjectSummary> {
    return this.context.open(id);
  }

  isDuplicateName(name: string, exceptId?: number): boolean {
    return this.context.isDuplicateName(name, exceptId);
  }

  coverUrl(id: number): string | null {
    return this.context.coverUrl(id);
  }

  ensureCover(id: number): void {
    this.context.ensureCover(id);
  }

  setCover(id: number, dataUrl: string): Promise<ProjectSummary> {
    return this.context.setCover(id, dataUrl);
  }

  clearCover(id: number): Promise<ProjectSummary> {
    return this.context.clearCover(id);
  }

  moduleStates(projectId: number): ProjectModuleState[] {
    return this.context.moduleStates(projectId);
  }

  moduleRowsOf(project: ProjectSummary): ProjectModuleRow[] {
    return moduleRows(this.catalog.catalog(), project, this.moduleStates(project.id));
  }

  moduleOf(moduleId: ProjectModuleId): ProjectModule {
    return projectModule(this.catalog.catalog(), moduleId);
  }

  usesArtStyle(template: ProjectTemplateId): boolean {
    return templateUsesArtStyle(this.catalog.catalog(), template);
  }

  moduleStateOf(projectId: number, moduleId: ProjectModuleId): ProjectModuleState {
    return this.context.moduleStateOf(projectId, moduleId);
  }

  ensureModules(projectId: number): Promise<ProjectModuleState[]> {
    return this.context.ensureModules(projectId);
  }

  imageCountOf(projectId: number): number | null {
    return this.context.imageCountOf(projectId);
  }

  refreshImageCount(projectId: number): Promise<void> {
    return this.context.refreshImageCount(projectId);
  }

  selectOnly(id: number): void {
    this.context.selectOnly(id);
  }

  clearSelection(): void {
    this.context.clearSelection();
  }

  setView(mode: ProjectViewMode): void {
    this.view.set(mode);
    writeStored(VIEW_STORAGE_KEY, mode);
  }

  setQuery(value: string): void {
    this.query.set(value);
  }

  setTemplateFilter(template: ProjectTemplateId | null): void {
    this.rawTemplates.set(template === null ? [] : [template]);
  }

  toggleTemplateFilter(template: ProjectTemplateId): void {
    this.rawTemplates.set(toggled(this.rawTemplates(), template));
  }

  toggleStatusFilter(status: ProjectStatus): void {
    this.rawStatuses.set(toggled(this.rawStatuses(), status));
  }

  clearFilters(): void {
    this.rawTemplates.set([]);
    this.rawStatuses.set([]);
  }

  clearQueryAndFilters(): void {
    this.query.set('');
    this.clearFilters();
  }

  toggleExpanded(key: string): void {
    this.expanded.set(toggled(this.expanded(), key));
  }

  isExpanded(key: string): boolean {
    return this.expanded().includes(key);
  }

  private resetView(): void {
    this.rawTemplates.set([]);
    this.rawStatuses.set([]);
    this.expanded.set([]);
    this.query.set('');
  }

  private buildFilters(): ProjectFilters {
    const templates = new Set<ProjectTemplateId>();
    const statuses = new Set<ProjectStatus>();
    for (const project of this.projects()) {
      templates.add(project.template);
      statuses.add(projectStatus(project));
    }
    return {
      templates: this.rawTemplates().filter(isKnown.bind(null, templates)),
      status: this.rawStatuses().filter(isKnown.bind(null, statuses)),
    };
  }

  private buildFilterActive(): boolean {
    return this.filters().templates.length + this.filters().status.length > 0;
  }

  private buildVisible(): ProjectSummary[] {
    return sortProjects(filterProjects(this.projects(), this.filters(), this.query()));
  }

  private buildIsEmpty(): boolean {
    return this.loaded() && this.projects().length === 0;
  }

  private buildTemplateCounts(): ProjectTemplateCount[] {
    const counts = new Map<ProjectTemplateId, number>();
    for (const project of this.projects()) {
      counts.set(project.template, (counts.get(project.template) ?? 0) + 1);
    }
    const rows: ProjectTemplateCount[] = [];
    for (const template of this.catalog.catalog().templates) {
      rows.push({ template: template.id, count: counts.get(template.id) ?? 0 });
    }
    return rows;
  }

  private buildStatusCounts(): ProjectStatusCount[] {
    const totals = this.totals();
    return [
      { status: 'active', count: totals.active },
      { status: 'archived', count: totals.archived },
    ];
  }
}
