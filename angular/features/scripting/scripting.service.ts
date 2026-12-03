import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { NovelKnowledge, ParagraphRow, TargetLang } from '@services/models/novel.models';
import { NovelStoreService } from '@services/novel-store.service';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { NovelKnowledgeService } from '../novel/novel.knowledge.service';
import { NovelService } from '../novel/novel.service';
import { NovelTranslationService } from '../novel/novel.translation.service';
import { ProjectError, ProjectSummary } from '../project/project.models';
import { toProjectError } from '../project/project.rules';
import { ProjectService } from '../project/project.service';
import { DerivedChapter, derivedChapters, normalizedScript } from './scripting.chapters';
import { storedScript, wireScript, wireUnit, withChapterUnits } from './scripting.chapters';
import { buildContext, castFor, unitSources } from './scripting.context';
import * as edit from './scripting.edit';
import { kbSnapshotOf } from './scripting.knowledge';
import { BlockPatch, BlockType, CastAddResult, CastMember, KbSnapshot } from './scripting.models';
import { MoveDirection, ResetScope, Script, ScriptChange, ScriptContext } from './scripting.models';
import { ScriptPreset, ScriptSource, ScriptUnit, ScriptView } from './scripting.models';
import { SourceParagraph, ViewFocus } from './scripting.models';
import { activeUnit, chaptersOf, emptyView, findBlock, findUnit } from './scripting.rules';
import { nextChapterRange, nextUnitChapters } from './scripting.rules';
import { chapterParagraphs, initialScript, unitSource, usesTranslation } from './scripting.source';

type PersistKind = 'unit' | 'script' | 'cast';

interface Persist {
  kind: PersistKind;
  unitId: string | null;
  progress: boolean;
}

interface Editable {
  project: ProjectSummary;
  script: Script;
  unit: ScriptUnit;
  cast: CastMember[];
}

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

function targetOf(project: ProjectSummary): TargetLang {
  return project.srcLang === 'EN' ? 'EN' : 'VI';
}

function knowledgeLangOf(project: ProjectSummary): TargetLang | 'src' {
  return usesTranslation(project) ? targetOf(project) : 'src';
}

function stampNow(): string {
  return new Date().toISOString();
}

@Injectable({ providedIn: 'root' })
export class ScriptingService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly projects = inject(ProjectService);
  private readonly novels = inject(NovelService);
  private readonly store = inject(NovelStoreService);
  private readonly translation = inject(NovelTranslationService);
  private readonly knowledge = inject(NovelKnowledgeService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly stored = signal<Record<number, Script>>({});
  private readonly scripts = computed(this.buildScripts.bind(this));
  private readonly views = signal<Record<number, ScriptView>>({});
  private readonly originals = signal<Record<string, ParagraphRow[]>>({});
  private readonly loadedIds = signal<Record<number, true>>({});
  private readonly chains = new Map<number, Promise<void>>();
  private workspacePath: string | null | undefined = undefined;

  readonly loading = signal(false);
  readonly error = signal<ProjectError | null>(null);

  constructor() {
    effect(this.syncWorkspace.bind(this));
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

  contextOf(projectId: number): ScriptContext | null {
    const project = this.projects.projectById(projectId);
    const script = this.scriptOf(projectId);
    if (!project || !script) {
      return null;
    }
    return buildContext({
      projectId,
      script,
      view: this.viewOf(projectId),
      kb: this.kbOf(project),
      hasNovel: project.novelId !== null,
      chapters: this.chapterMap(project, script),
      novelChapters: this.novelChapters(project),
    });
  }

  resettableUnitsOf(projectId: number): ScriptUnit[] {
    const project = this.projects.projectById(projectId);
    const script = this.scriptOf(projectId);
    if (!project || !script) {
      return [];
    }
    return edit.resettableUnits(script, unitSources(script, this.chapterMap(project, script)));
  }

  async load(projectId: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.projects.ensureLoaded();
      const project = this.requireProject(projectId);
      await this.loadNovelData(project);
      const saved = await this.ipc.invoke<Script | null>('scripting_get', { projectId });
      const script = saved ? normalizedScript(saved) : await this.createScript(project);
      this.stored.set({ ...this.stored(), [projectId]: script });
      this.loadedIds.set({ ...this.loadedIds(), [projectId]: true });
      await this.ensureSources(projectId);
    } catch (cause) {
      this.error.set(toProjectError(cause));
    } finally {
      this.loading.set(false);
    }
  }

  async ensureLoaded(projectId: number): Promise<void> {
    if (!this.isLoaded(projectId)) {
      await this.load(projectId);
    }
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

  async reload(projectId: number): Promise<void> {
    if (this.isLoaded(projectId)) {
      await this.flush(projectId);
      await this.load(projectId);
    }
  }

  flush(projectId: number): Promise<void> {
    return this.chains.get(projectId) ?? Promise.resolve();
  }

  selectUnit(projectId: number, unitId: string): void {
    const script = this.scriptOf(projectId);
    if (script && findUnit(script, unitId)) {
      this.patchView(projectId, { unit: unitId, sel: null });
      void this.ensureSources(projectId);
    }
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

  setPreset(projectId: number, preset: ScriptPreset): void {
    const script = this.scriptOf(projectId);
    if (script) {
      const change: ScriptChange = { script: edit.setPreset(script, preset), view: { sel: null } };
      this.commit(projectId, change, { kind: 'script', unitId: null, progress: true });
    }
  }

  addUnit(projectId: number): ScriptUnit | null {
    const script = this.scriptOf(projectId);
    const project = this.projects.projectById(projectId);
    if (!script || !project || !script.cfg.freeUnits) {
      return null;
    }
    const total = this.novelChapters(project);
    const next = edit.addUnitWith(script, nextUnitChapters(script, total));
    const unit = next.units[next.units.length - 1];
    this.commit(
      projectId,
      { script: next, view: { unit: unit.id, sel: null } },
      { kind: 'script', unitId: null, progress: true },
    );
    void this.ensureSources(projectId);
    return unit;
  }

  setUnitTitle(projectId: number, title: string): void {
    const target = this.activeOf(projectId);
    const script = this.scriptOf(projectId);
    if (script && target && script.cfg.preset === 'film') {
      const next = edit.setUnitTitle(script, target.id, title, stampNow());
      this.commit(projectId, { script: next, view: {} }, this.unitPersist(target.id));
    }
  }

  setUnitChapter(projectId: number, index: 0 | 1, value: number): void {
    const target = this.activeOf(projectId);
    const script = this.scriptOf(projectId);
    const project = this.projects.projectById(projectId);
    if (!script || !target || !project || !script.cfg.ranges) {
      return;
    }
    const max = this.chapterMax(project);
    const range = nextChapterRange(target.chs, index, value, max);
    const next = edit.setUnitChapters(script, target.id, range, stampNow());
    this.commit(projectId, { script: next, view: {} }, this.unitPersist(target.id));
    void this.ensureSources(projectId);
  }

  startWriting(projectId: number): string | null {
    const target = this.activeOf(projectId);
    const script = this.scriptOf(projectId);
    if (!script || !target) {
      return null;
    }
    const change = edit.startUnit(script, target.id, this.castOf(projectId), stampNow());
    this.commit(projectId, change, this.unitPersist(target.id));
    return change.view.sel ?? null;
  }

  addBlock(projectId: number, type: BlockType): string | null {
    const ctx = this.editable(projectId);
    if (!ctx || !ctx.script.cfg.types.includes(type)) {
      return null;
    }
    const blocks = ctx.unit.blocks ?? [];
    const selected = findBlock(ctx.unit, this.viewOf(projectId).sel);
    const after = selected ?? blocks[blocks.length - 1] ?? null;
    return this.applyInsert(projectId, ctx, after ? after.id : null, type);
  }

  insertAfter(projectId: number, blockId: string): string | null {
    const ctx = this.editable(projectId);
    const block = findBlock(ctx?.unit, blockId);
    if (!ctx || !block) {
      return null;
    }
    const type = edit.typeAfterEnter(ctx.script.cfg, block.type);
    return this.applyInsert(projectId, ctx, blockId, type);
  }

  removeBlock(projectId: number, blockId: string): void {
    const ctx = this.editable(projectId);
    if (ctx) {
      const change = edit.removeBlock(ctx.script, ctx.unit.id, blockId, stampNow());
      this.commit(projectId, change, this.unitPersist(ctx.unit.id));
    }
  }

  setBlockType(projectId: number, blockId: string, type: BlockType): void {
    const ctx = this.editable(projectId);
    if (ctx && ctx.script.cfg.types.includes(type)) {
      const change = edit.setBlockType(
        ctx.script,
        ctx.unit.id,
        blockId,
        type,
        ctx.cast,
        stampNow(),
      );
      this.commit(projectId, change, this.unitPersist(ctx.unit.id));
    }
  }

  cycleBlockType(projectId: number, blockId: string, backwards: boolean): void {
    const ctx = this.editable(projectId);
    const block = findBlock(ctx?.unit, blockId);
    if (ctx && block) {
      this.setBlockType(projectId, blockId, edit.cycleType(ctx.script.cfg, block.type, backwards));
    }
  }

  patchBlock(projectId: number, blockId: string, patch: BlockPatch): void {
    const ctx = this.editable(projectId);
    if (ctx) {
      const change = edit.patchBlock(ctx.script, ctx.unit.id, blockId, patch, stampNow());
      this.commit(projectId, change, this.unitPersist(ctx.unit.id));
    }
  }

  moveBlock(projectId: number, blockId: string, direction: MoveDirection): void {
    const ctx = this.editable(projectId);
    if (ctx) {
      const change = edit.moveBlock(ctx.script, ctx.unit.id, blockId, direction, stampNow());
      this.commit(projectId, change, this.unitPersist(ctx.unit.id));
    }
  }

  duplicateBlock(projectId: number, blockId: string): string | null {
    const ctx = this.editable(projectId);
    if (!ctx) {
      return null;
    }
    const change = edit.duplicateBlock(ctx.script, ctx.unit.id, blockId, stampNow());
    this.commit(projectId, change, this.unitPersist(ctx.unit.id));
    return change.view.sel ?? null;
  }

  applyDefault(projectId: number): boolean {
    const ctx = this.editable(projectId, false);
    if (!ctx) {
      return false;
    }
    const next = edit.applyDefault(
      ctx.script,
      ctx.unit.id,
      this.activeSource(projectId),
      stampNow(),
    );
    if (!next) {
      return false;
    }
    this.commit(projectId, { script: next, view: { sel: null } }, this.unitPersist(ctx.unit.id));
    return true;
  }

  resetUnits(projectId: number, scope: ResetScope): number {
    const script = this.scriptOf(projectId);
    const project = this.projects.projectById(projectId);
    const target = this.activeOf(projectId);
    if (!script || !project || !target) {
      return 0;
    }
    const sources = unitSources(script, this.chapterMap(project, script));
    const ids =
      scope === 'all' ? edit.resettableUnits(script, sources).map((unit) => unit.id) : [target.id];
    const result = edit.resetUnits(script, ids, sources, stampNow());
    if (result.count > 0) {
      this.commit(
        projectId,
        { script: result.script, view: { sel: null } },
        { kind: 'script', unitId: null, progress: true },
      );
    }
    return result.count;
  }

  addCastMember(projectId: number, name: string): CastAddResult {
    const script = this.scriptOf(projectId);
    if (!script) {
      return 'empty';
    }
    const cast = this.castOf(projectId);
    const added = edit.addExtraMember(script, cast, name, this.newCastId(cast));
    this.commit(
      projectId,
      { script: added.script, view: {} },
      { kind: 'cast', unitId: null, progress: false },
    );
    return added.result;
  }

  renameCastMember(projectId: number, id: string, name: string): void {
    const script = this.scriptOf(projectId);
    if (script) {
      this.commit(
        projectId,
        { script: edit.renameExtraMember(script, id, name), view: {} },
        { kind: 'cast', unitId: null, progress: false },
      );
    }
  }

  removeCastMember(projectId: number, id: string): boolean {
    const script = this.scriptOf(projectId);
    if (!script) {
      return false;
    }
    const next = edit.removeExtraMember(script, id);
    this.commit(
      projectId,
      { script: next, view: {} },
      { kind: 'cast', unitId: null, progress: false },
    );
    return next !== script;
  }

  reset(): void {
    this.stored.set({});
    this.views.set({});
    this.originals.set({});
    this.loadedIds.set({});
    this.chains.clear();
    this.loading.set(false);
    this.error.set(null);
  }

  private applyInsert(
    projectId: number,
    ctx: Editable,
    afterId: string | null,
    type: BlockType,
  ): string | null {
    const change = edit.insertBlock(ctx.script, ctx.unit.id, afterId, type, ctx.cast, stampNow());
    this.commit(projectId, change, this.unitPersist(ctx.unit.id));
    return change.view.sel ?? null;
  }

  private unitPersist(unitId: string): Persist {
    return { kind: 'unit', unitId, progress: true };
  }

  private commit(projectId: number, change: ScriptChange, persist: Persist): void {
    const before = this.scriptOf(projectId);
    const previous = this.stored()[projectId];
    if (!before || !previous || change.script === before) {
      return;
    }
    const pinned = this.pinnedUnit(projectId, before);
    const next = storedScript(previous, change.script);
    this.stored.set({ ...this.stored(), [projectId]: next });
    this.patchView(projectId, { ...pinned, ...change.view });
    this.enqueue(projectId, this.persist.bind(this, projectId, next, persist));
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

  private async persist(projectId: number, script: Script, persist: Persist): Promise<void> {
    try {
      await this.write(projectId, script, persist);
      if (persist.progress) {
        await this.projects.refreshModules(projectId);
      }
    } catch (cause) {
      this.error.set(toProjectError(cause));
    }
  }

  private async write(projectId: number, script: Script, persist: Persist): Promise<void> {
    if (persist.kind === 'script') {
      await this.ipc.invoke<void>('scripting_save', { projectId, script: wireScript(script) });
    } else if (persist.kind === 'cast') {
      await this.ipc.invoke<void>('scripting_cast_save', {
        projectId,
        extraCast: script.extraCast,
      });
    } else {
      await this.writeUnit(projectId, script, persist.unitId);
    }
  }

  private async writeUnit(projectId: number, script: Script, unitId: string | null): Promise<void> {
    const unit = findUnit(script, unitId);
    if (unit) {
      await this.ipc.invoke<void>('scripting_unit_save', {
        projectId,
        unit: wireUnit(unit),
        seq: script.seq,
      });
    }
  }

  private editable(projectId: number, needBlocks = true): Editable | null {
    const project = this.projects.projectById(projectId);
    const script = this.scriptOf(projectId);
    const unit = script ? activeUnit(script, this.viewOf(projectId).unit) : null;
    if (!project || !script || !unit) {
      return null;
    }
    if (needBlocks && !unit.blocks) {
      return null;
    }
    return { project, script, unit, cast: this.castOf(projectId) };
  }

  private activeOf(projectId: number): ScriptUnit | null {
    const script = this.scriptOf(projectId);
    return script && !script.choose ? activeUnit(script, this.viewOf(projectId).unit) : null;
  }

  private activeSource(projectId: number): ScriptSource | null {
    const project = this.projects.projectById(projectId);
    const script = this.scriptOf(projectId);
    const target = this.activeOf(projectId);
    return project && script && target
      ? unitSource(target, this.chapterMap(project, script))
      : null;
  }

  private castOf(projectId: number): CastMember[] {
    const project = this.projects.projectById(projectId);
    const script = this.scriptOf(projectId);
    return project && script ? castFor(script, this.kbOf(project)) : [];
  }

  private newCastId(cast: CastMember[]): string {
    let id = `spk${Date.now().toString(36)}`;
    while (cast.some((member) => member.id === id)) {
      id = `${id}x`;
    }
    return id;
  }

  private chapterMax(project: ProjectSummary): number {
    const total = this.novelChapters(project);
    return total || 99;
  }

  private patchView(projectId: number, patch: Partial<ScriptView>): void {
    if (Object.keys(patch).length === 0) {
      return;
    }
    this.views.set({ ...this.views(), [projectId]: { ...this.viewOf(projectId), ...patch } });
  }

  private kbOf(project: ProjectSummary): KbSnapshot | null {
    if (project.novelId === null) {
      return null;
    }
    return snapshotOf(this.knowledge.of(project.novelId, knowledgeLangOf(project)));
  }

  private chapterMap(
    project: ProjectSummary,
    script: Script,
  ): Record<number, SourceParagraph[] | null> {
    const map: Record<number, SourceParagraph[] | null> = {};
    if (project.novelId === null) {
      return map;
    }
    for (const unit of script.units) {
      for (const seq of chaptersOf(unit)) {
        map[seq] ??= this.paragraphsOf(project, project.novelId, seq);
      }
    }
    return map;
  }

  private paragraphsOf(
    project: ProjectSummary,
    novelId: number,
    seq: number,
  ): SourceParagraph[] | null {
    const translated = usesTranslation(project);
    const row = this.novels.chaptersOf(novelId).find((item) => item.seq === seq);
    const passages = row
      ? this.translation.of(novelId, targetOf(project)).chapters[row.id]?.passages
      : undefined;
    return chapterParagraphs({
      seq,
      originals: this.originals()[originalKey(novelId, seq)],
      passages,
      translated,
    });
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
    const rows = await this.store.chapterRead(novelId, row.id);
    this.originals.set({ ...this.originals(), [originalKey(novelId, seq)]: rows });
  }

  private async loadNovelData(project: ProjectSummary): Promise<void> {
    if (project.novelId === null) {
      return;
    }
    await this.novels.loadChapters(project.novelId);
    await Promise.all([
      usesTranslation(project)
        ? this.translation.ensure(project.novelId, targetOf(project))
        : Promise.resolve(),
      this.knowledge.ensure(project.novelId, knowledgeLangOf(project)),
    ]);
  }

  private async createScript(project: ProjectSummary): Promise<Script> {
    const script = initialScript(project);
    await this.ipc.invoke<void>('scripting_save', {
      projectId: project.id,
      script: wireScript(script),
    });
    return script;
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
        ? this.translation.of(novelId, targetOf(project))
        : null,
    });
  }

  private novelChapters(project: ProjectSummary): number {
    return project.novelId === null ? 0 : this.novels.chaptersOf(project.novelId).length;
  }

  private requireProject(projectId: number): ProjectSummary {
    const project = this.projects.projectById(projectId);
    if (!project) {
      throw { code: 'not_found', detail: `Project ${projectId} not found` };
    }
    return project;
  }

  private syncWorkspace(): void {
    const path = this.workspace.current()?.path ?? null;
    untracked(this.applyWorkspace.bind(this, path));
  }

  private applyWorkspace(path: string | null): void {
    if (path !== this.workspacePath) {
      this.workspacePath = path;
      this.reset();
    }
  }
}
