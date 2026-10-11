import { computed, inject, Injectable, signal } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { withoutKeys } from '@shared/utils/collection';

import { NovelKnowledge, ParagraphRow } from './models/novel.models';
import { ProjectError, ProjectSummary, toProjectError } from './models/project.models';
import { activeUnit, BlockIdMap, castAddResult, castCandidatesOf } from './models/scripting.models';
import { castFor } from './models/scripting.models';
import { chaptersOf } from './models/scripting.models';
import {
  CastAddResult,
  CastMember,
  DerivedChapter,
  derivedChapters,
} from './models/scripting.models';
import { emptyView, findBlock, findUnit, initialScript } from './models/scripting.models';
import { kbSnapshotOf } from './models/scripting.models';
import { importKbCast, knowledgeLangOf, normalizedScript } from './models/scripting.models';
import { remappedView, removeCastMember, renameCastMember } from './models/scripting.models';
import { savedIdMap, ScriptUnit, withSavedUnit } from './models/scripting.models';
import { storedScript, targetOf } from './models/scripting.models';
import { KbSnapshot, Script, ScriptChange, ScriptView, ViewFocus } from './models/scripting.models';
import { usesTranslation, wireScript, wireUnit, withChapterUnits } from './models/scripting.models';
import { NovelContextService } from './novel-context.service';
import { NovelStoreService } from './novel-store.service';
import { ScriptingStoreService } from './preproduction-scripting-store.service';
import { ProjectContextService } from './project-context.service';
import { watchWorkspacePath, WorkspaceContextService } from './workspace-context.service';

export type ScriptingPersistKind = 'unit' | 'script';

export interface ScriptingPersist {
  kind: ScriptingPersistKind;
  unitId: string | null;
  progress: boolean;
}

const UNIT_CONFLICT_MARKER = 'changed since it was read';
const SCRIPTING_CHANGED_EVENT = 'scripting-changed';

const snapshots = new WeakMap<NovelKnowledge, KbSnapshot>();

function snapshotOf(knowledge: NovelKnowledge): KbSnapshot {
  const cached = snapshots.get(knowledge);
  if (cached) {
    return cached;
  }
  const built = kbSnapshotOf(knowledge);
  snapshots.set(knowledge, built);
  return built;
}

function originalKey(novelId: number, seq: number): string {
  return `${novelId}:${seq}`;
}

interface ScriptingChangedPayload {
  projectId: number;
}

function isUnitConflict(cause: unknown): boolean {
  return toProjectError(cause).detail.includes(UNIT_CONFLICT_MARKER);
}

@Injectable({ providedIn: 'root' })
export class ScriptingContextService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly store = inject(ScriptingStoreService);
  private readonly novelStore = inject(NovelStoreService);
  private readonly projects = inject(ProjectContextService);
  private readonly novels = inject(NovelContextService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly stored = signal<Record<number, Script>>({});
  private readonly scripts = computed(this.buildScripts.bind(this));
  private readonly views = signal<Record<number, ScriptView>>({});
  private readonly loadedIds = signal<Record<number, true>>({});
  private readonly busy = signal(false);
  private readonly failure = signal<ProjectError | null>(null);
  private readonly originals = signal<Record<string, ParagraphRow[]>>({});
  private readonly chains = new Map<number, Promise<void>>();

  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();

  constructor() {
    watchWorkspacePath(this.workspace.current, this.reset.bind(this));
    void this.ipc.onEvent<ScriptingChangedPayload>(
      SCRIPTING_CHANGED_EVENT,
      this.onScriptingChanged.bind(this),
    );
  }

  isLoaded(projectId: number): boolean {
    return this.loadedIds()[projectId] === true;
  }

  scriptOf(projectId: number): Script | null {
    return this.scripts()[projectId] ?? null;
  }

  viewOf(projectId: number): ScriptView {
    return this.views()[projectId] ?? emptyView();
  }

  originalOf(novelId: number, seq: number): ParagraphRow[] | undefined {
    return this.originals()[originalKey(novelId, seq)];
  }

  kbOf(projectId: number): KbSnapshot | null {
    const project = this.projects.projectById(projectId);
    return project ? this.kbOfProject(project) : null;
  }

  knowledgeOf(projectId: number): NovelKnowledge | null {
    const project = this.projects.projectById(projectId);
    return project?.novelId == null
      ? null
      : this.novels.knowledge.of(project.novelId, knowledgeLangOf(project));
  }

  castOf(projectId: number): CastMember[] {
    const script = this.scriptOf(projectId);
    return script ? castFor(script) : [];
  }

  patchView(projectId: number, patch: Partial<ScriptView>): void {
    if (Object.keys(patch).length === 0) {
      return;
    }
    this.views.set({ ...this.views(), [projectId]: { ...this.viewOf(projectId), ...patch } });
  }

  selectUnit(projectId: number, unitId: string): boolean {
    const script = this.scriptOf(projectId);
    if (!script || !findUnit(script, unitId)) {
      return false;
    }
    this.patchView(projectId, { unit: unitId, sel: null });
    void this.ensureSources(projectId);
    return true;
  }

  selectBlock(projectId: number, blockId: string | null): void {
    this.patchView(projectId, { sel: blockId });
  }

  gotoBlock(projectId: number, blockId: string): void {
    this.patchView(projectId, { sel: blockId, goto: blockId });
  }

  consumeFocus(projectId: number): ViewFocus {
    const view = this.viewOf(projectId);
    const pending: ViewFocus = { focus: view.focus, goto: view.goto };
    this.patchView(projectId, { focus: null, goto: null });
    return pending;
  }

  async load(projectId: number): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      await this.projects.ensureLoaded();
      const project = this.requireProject(projectId);
      await this.loadNovelData(project);
      const saved = await this.store.scriptingGet(projectId);
      const script = saved ? normalizedScript(saved) : await this.createScript(project);
      this.stored.set({ ...this.stored(), [projectId]: script });
      this.loadedIds.set({ ...this.loadedIds(), [projectId]: true });
    } catch (cause) {
      this.fail(cause);
    } finally {
      this.busy.set(false);
    }
    await this.settleSources(projectId);
  }

  async ensureLoaded(projectId: number): Promise<void> {
    if (this.isLoaded(projectId)) {
      await this.settleSources(projectId);
    } else {
      await this.load(projectId);
    }
  }

  async reload(projectId: number): Promise<void> {
    if (this.isLoaded(projectId)) {
      await this.flush(projectId);
      await this.load(projectId);
      this.settleView(projectId);
    }
  }

  async delete(projectId: number): Promise<void> {
    const loaded = this.isLoaded(projectId);
    await this.flush(projectId);
    await this.store.scriptingDelete(projectId);
    this.forget(projectId);
    if (loaded) {
      await this.load(projectId);
    }
    await this.projects.refreshModules(projectId);
  }

  async ensureSources(projectId: number): Promise<void> {
    const project = this.projects.projectById(projectId);
    const script = this.scriptOf(projectId);
    if (!project || !script || project.novelId === null) {
      return;
    }
    const wanted = new Set<number>();
    const active = activeUnit(script, this.viewOf(projectId).unit);
    for (const unit of script.units) {
      if (unit === active || (unit.blocks && unit.blocks.length > 0)) {
        for (const seq of chaptersOf(unit)) {
          wanted.add(seq);
        }
      }
    }
    await Promise.all([...wanted].map((seq) => this.loadOriginal(project, seq)));
  }

  async reloadSources(projectId: number): Promise<void> {
    const project = this.projects.projectById(projectId);
    if (!project || project.novelId === null) {
      return;
    }
    const prefix = `${project.novelId}:`;
    const kept: Record<string, ParagraphRow[]> = {};
    for (const key of Object.keys(this.originals())) {
      if (!key.startsWith(prefix)) {
        kept[key] = this.originals()[key];
      }
    }
    this.originals.set(kept);
    await this.loadNovelData(project);
    await this.ensureSources(projectId);
  }

  flush(projectId: number): Promise<void> {
    return this.chains.get(projectId) ?? Promise.resolve();
  }

  async loadNovelData(project: ProjectSummary): Promise<void> {
    if (project.novelId === null) {
      return;
    }
    await this.novels.loadChapters(project.novelId);
    await Promise.all([
      usesTranslation(project)
        ? this.novels.translation.ensure(project.novelId, targetOf(project))
        : Promise.resolve(),
      this.novels.knowledge.ensure(project.novelId, knowledgeLangOf(project)),
    ]);
  }

  commit(projectId: number, change: ScriptChange, persist: ScriptingPersist): void {
    const before = this.scriptOf(projectId);
    const previous = this.stored()[projectId];
    if (!before || !previous || change.script === before) {
      return;
    }
    const pinned = this.pinnedUnit(projectId, before);
    const next = storedScript(previous, change.script);
    this.stored.set({ ...this.stored(), [projectId]: next });
    this.patchView(projectId, { ...pinned, ...change.view });
    this.enqueue(projectId, this.persist.bind(this, projectId, persist));
  }

  async addCastMember(projectId: number, name: string): Promise<CastAddResult> {
    const script = this.scriptOf(projectId);
    const result = script ? castAddResult(script.cast, name) : 'empty';
    if (result === 'added') {
      this.enqueueCast(projectId, () => this.store.scriptingCastAdd(projectId, name));
      await this.flush(projectId);
    }
    return result;
  }

  importKbCast(projectId: number): number {
    const script = this.scriptOf(projectId);
    if (!script) {
      return 0;
    }
    const kb = this.kbOf(projectId);
    const imported = importKbCast(script, kb);
    const candidates = castCandidatesOf(kb);
    this.applyCast(projectId, imported.script.cast);
    this.enqueueCast(projectId, () => this.store.scriptingCastImport(projectId, candidates));
    return imported.added;
  }

  renameCastMember(projectId: number, id: string, name: string): void {
    const script = this.scriptOf(projectId);
    if (!script) {
      return;
    }
    const next = renameCastMember(script, id, name);
    if (next !== script) {
      this.applyCast(projectId, next.cast);
      this.enqueueCast(projectId, () => this.store.scriptingCastRename(projectId, id, name));
    }
  }

  removeCastMember(projectId: number, id: string): boolean {
    const script = this.scriptOf(projectId);
    if (!script) {
      return false;
    }
    const next = removeCastMember(script, id);
    if (next === script) {
      return false;
    }
    this.applyCast(projectId, next.cast);
    this.enqueueCast(projectId, () => this.store.scriptingCastRemove(projectId, id));
    return true;
  }

  fail(cause: unknown): void {
    this.failure.set(toProjectError(cause));
  }

  reset(): void {
    this.originals.set({});
    this.stored.set({});
    this.views.set({});
    this.loadedIds.set({});
    this.chains.clear();
    this.busy.set(false);
    this.failure.set(null);
  }

  private forget(projectId: number): void {
    const ids = new Set([projectId]);
    this.stored.set(withoutKeys(this.stored(), ids));
    this.views.set(withoutKeys(this.views(), ids));
    this.loadedIds.set(withoutKeys(this.loadedIds(), ids));
    this.chains.delete(projectId);
  }

  private kbOfProject(project: ProjectSummary): KbSnapshot | null {
    if (project.novelId === null) {
      return null;
    }
    return snapshotOf(this.novels.knowledge.of(project.novelId, knowledgeLangOf(project)));
  }

  private async loadOriginal(project: ProjectSummary, seq: number): Promise<void> {
    const novelId = project.novelId;
    const row =
      novelId === null
        ? undefined
        : this.novels.chaptersOf(novelId).find((item) => item.seq === seq);
    if (novelId === null || !row || this.originals()[originalKey(novelId, seq)]) {
      return;
    }
    const rows = await this.novelStore.chapterRead(novelId, row.id);
    this.originals.set({ ...this.originals(), [originalKey(novelId, seq)]: rows });
  }

  private async settleSources(projectId: number): Promise<void> {
    try {
      await this.ensureSources(projectId);
    } catch (cause) {
      this.fail(cause);
    }
  }

  private settleView(projectId: number): void {
    const script = this.scriptOf(projectId);
    const view = this.viewOf(projectId);
    if (!script) {
      return;
    }
    const unit = findUnit(script, view.unit) ? view.unit : null;
    const sel = findBlock(activeUnit(script, unit), view.sel) ? view.sel : null;
    if (unit !== view.unit || sel !== view.sel) {
      this.patchView(projectId, { unit, sel });
    }
  }

  private pinnedUnit(projectId: number, script: Script): Partial<ScriptView> {
    const view = this.viewOf(projectId);
    const active = activeUnit(script, view.unit);
    return view.unit === null && active ? { unit: active.id } : {};
  }

  private enqueue(projectId: number, task: () => Promise<void>): void {
    const previous = this.chains.get(projectId) ?? Promise.resolve();
    this.chains.set(projectId, previous.then(task));
  }

  private async persist(projectId: number, persist: ScriptingPersist): Promise<void> {
    try {
      await this.write(projectId, persist);
      if (persist.progress) {
        await this.projects.refreshModules(projectId);
      }
    } catch (cause) {
      await this.recover(projectId, cause);
    }
  }

  private async recover(projectId: number, cause: unknown): Promise<void> {
    if (isUnitConflict(cause)) {
      await this.load(projectId);
      this.settleView(projectId);
    } else {
      this.fail(cause);
    }
  }

  private onScriptingChanged(payload: ScriptingChangedPayload): void {
    void this.reload(payload.projectId);
  }

  private enqueueCast(projectId: number, call: () => Promise<CastMember[]>): void {
    this.enqueue(projectId, this.persistCast.bind(this, projectId, call));
  }

  private async persistCast(projectId: number, call: () => Promise<CastMember[]>): Promise<void> {
    try {
      this.applyCast(projectId, await call());
    } catch (cause) {
      this.fail(cause);
    }
  }

  private applyCast(projectId: number, cast: CastMember[]): void {
    const current = this.stored()[projectId];
    if (current) {
      this.stored.set({ ...this.stored(), [projectId]: { ...current, cast } });
    }
  }

  private async write(projectId: number, persist: ScriptingPersist): Promise<void> {
    const script = this.stored()[projectId];
    if (!script) {
      return;
    }
    if (persist.kind === 'script') {
      await this.store.scriptingSave(projectId, wireScript(script));
    } else {
      await this.writeUnit(projectId, script, persist.unitId);
    }
  }

  private async writeUnit(projectId: number, script: Script, unitId: string | null): Promise<void> {
    const unit = findUnit(script, unitId);
    if (unit) {
      const saved = await this.store.scriptingUnitSave(projectId, wireUnit(unit));
      this.applySaved(projectId, savedIdMap(unit, saved), saved);
    }
  }

  private applySaved(projectId: number, ids: BlockIdMap, saved: ScriptUnit): void {
    const current = this.stored()[projectId];
    if (!current) {
      return;
    }
    this.stored.set({ ...this.stored(), [projectId]: withSavedUnit(current, saved, ids) });
    this.patchView(projectId, remappedView(this.viewOf(projectId), ids));
  }

  private async createScript(project: ProjectSummary): Promise<Script> {
    const created = await this.store.scriptingCreate(
      project.id,
      wireScript(initialScript(project)),
    );
    return normalizedScript(created);
  }

  private buildScripts(): Record<number, Script> {
    const stored = this.stored();
    const scripts: Record<number, Script> = {};
    for (const key of Object.keys(stored)) {
      const projectId = Number(key);
      const project = this.projects.projectById(projectId);
      const chapters = project ? this.derivedChaptersOf(project) : [];
      scripts[projectId] = withChapterUnits(stored[projectId], chapters);
    }
    return scripts;
  }

  private derivedChaptersOf(project: ProjectSummary): DerivedChapter[] {
    const novelId = project.novelId;
    if (novelId === null) {
      return [];
    }
    return derivedChapters({
      rows: this.novels.chaptersOf(novelId),
      translation: usesTranslation(project)
        ? this.novels.translation.of(novelId, targetOf(project))
        : null,
    });
  }

  private requireProject(projectId: number): ProjectSummary {
    const project = this.projects.projectById(projectId);
    if (!project) {
      throw { code: 'not_found', detail: `Project ${projectId} not found` };
    }
    return project;
  }
}
