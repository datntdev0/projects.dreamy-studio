import { computed, inject, Injectable, signal } from '@angular/core';

import { completeModuleStates, idleModuleState } from './models/project.models';
import { moduleStateById, ProjectError, ProjectInput } from './models/project.models';
import { ProjectModuleId, ProjectModuleState, ProjectPatch } from './models/project.models';
import { projectTotals } from './models/project.models';
import { ProjectSummary, ProjectTotals, toProjectError } from './models/project.models';
import { ProjectStoreService } from './project-store.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

function findProject(projects: ProjectSummary[], id: number): ProjectSummary | undefined {
  for (const project of projects) {
    if (project.id === id) {
      return project;
    }
  }
  return undefined;
}

function replaceProject(projects: ProjectSummary[], next: ProjectSummary): ProjectSummary[] {
  const rows: ProjectSummary[] = [];
  for (const project of projects) {
    rows.push(project.id === next.id ? next : project);
  }
  return rows;
}

function archiveProjects(
  projects: ProjectSummary[],
  ids: Set<number>,
  archived: boolean,
): ProjectSummary[] {
  const rows: ProjectSummary[] = [];
  for (const project of projects) {
    rows.push(ids.has(project.id) ? { ...project, archived } : project);
  }
  return rows;
}

function withoutProjects(projects: ProjectSummary[], ids: Set<number>): ProjectSummary[] {
  const rows: ProjectSummary[] = [];
  for (const project of projects) {
    if (!ids.has(project.id)) {
      rows.push(project);
    }
  }
  return rows;
}

function omitKeys<T>(record: Record<number, T>, removed: Set<number>): Record<number, T> {
  const next: Record<number, T> = {};
  for (const key of Object.keys(record)) {
    const id = Number(key);
    if (!removed.has(id)) {
      next[id] = record[id] as T;
    }
  }
  return next;
}

function matchesName(
  project: ProjectSummary,
  needle: string,
  exceptId: number | undefined,
): boolean {
  return project.id !== exceptId && project.name.trim().toLocaleLowerCase() === needle;
}

@Injectable({ providedIn: 'root' })
export class ProjectContextService {
  private readonly store = inject(ProjectStoreService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly items = signal<ProjectSummary[]>([]);
  private readonly selected = signal<number | null>(null);
  private readonly covers = signal<Record<number, string | null>>({});
  private readonly pendingCovers = new Set<number>();
  private readonly modules = signal<Record<number, ProjectModuleState[]>>({});
  private readonly pendingModules = new Map<number, Promise<ProjectModuleState[]>>();
  private readonly imageCounts = signal<Record<number, number>>({});
  private readonly done = signal(false);
  private readonly busy = signal(false);
  private readonly failure = signal<ProjectError | null>(null);
  private epoch = 0;

  readonly projects = this.items.asReadonly();
  readonly loaded = this.done.asReadonly();
  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();
  readonly selectedId = computed(this.buildSelectedId.bind(this));
  readonly totals = computed(this.buildTotals.bind(this));

  constructor() {
    watchWorkspacePath(this.workspace.current, this.applyWorkspace.bind(this));
  }

  async load(): Promise<void> {
    const epoch = this.epoch;
    this.busy.set(true);
    this.failure.set(null);
    try {
      const rows = await this.store.projectList();
      if (epoch === this.epoch) {
        this.items.set(rows);
        this.done.set(true);
        this.pruneSelection();
      }
    } catch (cause) {
      if (epoch === this.epoch) {
        this.failure.set(toProjectError(cause));
      }
    } finally {
      if (epoch === this.epoch) {
        this.busy.set(false);
      }
    }
  }

  async ensureLoaded(): Promise<void> {
    if (!this.done() && !this.busy()) {
      await this.load();
    }
  }

  projectById(id: number): ProjectSummary | undefined {
    return findProject(this.items(), id);
  }

  async create(input: ProjectInput): Promise<ProjectSummary> {
    const created = await this.store.projectCreate(input);
    this.items.set([created, ...this.items()]);
    return created;
  }

  async duplicate(id: number, name: string): Promise<ProjectSummary> {
    const copy = await this.store.projectDuplicate(id, name);
    this.items.set([copy, ...this.items()]);
    this.selected.set(copy.id);
    return copy;
  }

  async update(id: number, patch: ProjectPatch): Promise<ProjectSummary> {
    return this.apply(await this.store.projectUpdate(id, patch));
  }

  async setArchived(ids: number[], archived: boolean): Promise<void> {
    await this.store.projectArchive(ids, archived);
    this.items.set(archiveProjects(this.items(), new Set(ids), archived));
  }

  async remove(ids: number[]): Promise<number> {
    const count = await this.store.projectDelete(ids);
    const removed = new Set(ids);
    this.items.set(withoutProjects(this.items(), removed));
    this.selected.set(this.selectionAfterRemoval(removed));
    this.covers.set(omitKeys(this.covers(), removed));
    this.modules.set(omitKeys(this.modules(), removed));
    return count;
  }

  async open(id: number): Promise<ProjectSummary> {
    return this.apply(await this.store.projectOpen(id));
  }

  isDuplicateName(name: string, exceptId?: number): boolean {
    const needle = name.trim().toLocaleLowerCase();
    if (!needle) {
      return false;
    }
    for (const project of this.items()) {
      if (matchesName(project, needle, exceptId)) {
        return true;
      }
    }
    return false;
  }

  selectOnly(id: number): void {
    this.selected.set(id);
  }

  clearSelection(): void {
    this.selected.set(null);
  }

  coverUrl(id: number): string | null {
    return this.covers()[id] ?? null;
  }

  ensureCover(id: number): void {
    if (this.covers()[id] !== undefined || this.pendingCovers.has(id)) {
      return;
    }
    this.pendingCovers.add(id);
    void this.fetchCover(id);
  }

  async setCover(id: number, dataUrl: string): Promise<ProjectSummary> {
    const next = await this.store.projectCoverSet(id, dataUrl);
    this.covers.set({ ...this.covers(), [id]: dataUrl });
    return this.apply(next);
  }

  async clearCover(id: number): Promise<ProjectSummary> {
    const next = await this.store.projectCoverClear(id);
    this.covers.set({ ...this.covers(), [id]: null });
    return this.apply(next);
  }

  moduleStates(projectId: number): ProjectModuleState[] {
    const ids = this.projectById(projectId)?.modules ?? [];
    return completeModuleStates(ids, this.modules()[projectId]);
  }

  moduleStateOf(projectId: number, moduleId: ProjectModuleId): ProjectModuleState {
    return moduleStateById(this.moduleStates(projectId), moduleId) ?? idleModuleState(moduleId);
  }

  async ensureModules(projectId: number): Promise<ProjectModuleState[]> {
    if (this.modules()[projectId]) {
      return this.moduleStates(projectId);
    }
    return this.pendingModules.get(projectId) ?? this.requestModules(projectId);
  }

  async refreshModules(projectId: number): Promise<ProjectModuleState[]> {
    this.pendingModules.delete(projectId);
    return this.requestModules(projectId);
  }

  imageCountOf(projectId: number): number | null {
    return this.imageCounts()[projectId] ?? null;
  }

  async refreshImageCount(projectId: number): Promise<void> {
    const epoch = this.epoch;
    try {
      const count = await this.store.projectImageCount(projectId);
      if (epoch === this.epoch) {
        this.imageCounts.set({ ...this.imageCounts(), [projectId]: count });
      }
    } catch {
      return;
    }
  }

  private apply(next: ProjectSummary): ProjectSummary {
    this.items.set(replaceProject(this.items(), next));
    return next;
  }

  private async fetchCover(id: number): Promise<void> {
    const epoch = this.epoch;
    let url: string | null = null;
    try {
      url = await this.store.projectCoverGet(id);
    } catch {
      url = null;
    }
    this.pendingCovers.delete(id);
    if (epoch === this.epoch) {
      this.covers.set({ ...this.covers(), [id]: url });
    }
  }

  private async requestModules(projectId: number): Promise<ProjectModuleState[]> {
    const request = this.fetchModules(projectId, this.epoch);
    this.pendingModules.set(projectId, request);
    const states = await request;
    if (this.pendingModules.get(projectId) === request) {
      this.pendingModules.delete(projectId);
    }
    return states;
  }

  private async fetchModules(projectId: number, epoch: number): Promise<ProjectModuleState[]> {
    let rows: ProjectModuleState[] | null = null;
    try {
      rows = await this.store.projectModules(projectId);
    } catch {
      rows = null;
    }
    if (epoch === this.epoch) {
      this.modules.set({ ...this.modules(), [projectId]: rows ?? [] });
    }
    return this.moduleStates(projectId);
  }

  private applyWorkspace(path: string | null): void {
    this.reset();
    if (path !== null) {
      void this.load();
    }
  }

  private reset(): void {
    this.epoch += 1;
    this.items.set([]);
    this.selected.set(null);
    this.covers.set({});
    this.pendingCovers.clear();
    this.modules.set({});
    this.pendingModules.clear();
    this.imageCounts.set({});
    this.done.set(false);
    this.busy.set(false);
    this.failure.set(null);
  }

  private pruneSelection(): void {
    const id = this.selected();
    if (id !== null && !this.projectById(id)) {
      this.selected.set(null);
    }
  }

  private selectionAfterRemoval(removed: Set<number>): number | null {
    const id = this.selected();
    return id !== null && removed.has(id) ? null : id;
  }

  private buildSelectedId(): number | null {
    const id = this.selected();
    return id !== null && this.projectById(id) ? id : null;
  }

  private buildTotals(): ProjectTotals {
    return projectTotals(this.items());
  }
}
