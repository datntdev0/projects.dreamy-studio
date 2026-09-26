import { inject, Injectable, signal } from '@angular/core';
import { ArtStyleService } from '@features/artstyle/artstyle.service';
import { FLOW_SESSION_ID } from '@features/canvas/canvas.defs';
import { IntegrationContextService } from '@services/integration-context.service';
import { PipelineEvent, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { trackPipeline, withoutPipeline, withStarted } from '@services/models/pipeline.models';
import { ProjectError, ProjectSummary } from '@services/models/project.models';
import { toProjectError } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { PipelineContextService } from '@services/pipeline-context.service';
import { PipelineStoreService } from '@services/pipeline-store.service';
import { ProjectContextService } from '@services/project-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastTone } from '@shared/toast/toast.models';
import { ToastService } from '@shared/toast/toast.service';

import { knowledgeCandidates, lookText } from './character.knowledge';
import { Character, CharacterBook, CharacterContext, CharacterEngineId } from './character.models';
import { CharacterOutfit, CharacterRenameResult, CharacterRole } from './character.models';
import { CharacterRunParams, CharacterSheetTask, CharacterStyleId } from './character.models';
import { CharacterView, ImportSheetRequest, KbCandidate, SheetFile } from './character.models';
import { SheetImportSource, SheetRef, SheetTarget } from './character.models';
import { promptInput, recipeKindOf } from './character.prompt';
import { addCharacter, addOutfit, CHARACTER_ROLES, EMPTY_VIEW } from './character.rules';
import { findCharacter, findTarget, hasSheetPath, kbCandidates } from './character.rules';
import { missingSheets, nameTaken, normalizedBook, progressOf, refOfKey } from './character.rules';
import { removeCharacter, removeOutfit, roleGroups, selectedOutfit } from './character.rules';
import { sheetKey, uniqueName, updateCharacter, updateOutfit, withActive } from './character.rules';
import { withoutVersion, withVersion } from './character.rules';
import { CHARACTER_KIND, refsOfTasks, sheetTasks, taskRequestOf } from './character.run';

export const CHARACTER_NAME_ID = 'cr-cname';

export const CHARACTER_MEDIA_SCHEME = 'dreamy-character';

function withGenerated(outfit: CharacterOutfit, file: SheetFile): CharacterOutfit {
  return hasSheetPath(outfit, file.path) ? outfit : withVersion(outfit, file);
}

export function outfitNameId(outfitId: string): string {
  return `cr-oname-${outfitId}`;
}

@Injectable({ providedIn: 'root' })
export class CharacterService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly pipelineStore = inject(PipelineStoreService);
  private readonly projects = inject(ProjectContextService);
  private readonly knowledge = inject(NovelContextService).knowledge;
  private readonly language = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly integration = inject(IntegrationContextService);
  private readonly artStyles = inject(ArtStyleService);
  private readonly books = signal<Record<number, CharacterBook>>({});
  private readonly views = signal<Record<number, CharacterView>>({});
  private readonly running = signal<Record<number, string[]>>({});
  private readonly runs = signal<Record<number, number[]>>({});
  private readonly pipelines = signal<PipelineSnapshot[]>([]);
  private readonly finishedIds = new Set<number>();
  private readonly chains = new Map<number, Promise<void>>();

  readonly loading = signal(false);
  readonly error = signal<ProjectError | null>(null);
  readonly activePipelines = this.pipelines.asReadonly();

  constructor() {
    inject(PipelineContextService).register(this.activePipelines);
  }

  isLoaded(projectId: number): boolean {
    return this.books()[projectId] !== undefined;
  }

  bookOf(projectId: number): CharacterBook | null {
    return this.books()[projectId] ?? null;
  }

  viewOf(projectId: number): CharacterView {
    return this.views()[projectId] ?? EMPTY_VIEW;
  }

  contextOf(projectId: number): CharacterContext | null {
    const book = this.bookOf(projectId);
    if (!book) {
      return null;
    }
    const view = this.viewOf(projectId);
    const character = findCharacter(book, view.characterId) ?? book.characters[0] ?? null;
    return {
      projectId,
      book,
      view,
      character,
      outfit: selectedOutfit(character, view.outfitId),
      groups: roleGroups(book),
      progress: progressOf(book),
      missing: missingSheets(book),
      running: this.running()[projectId] ?? [],
      candidates: kbCandidates(book, this.kbOf(projectId)),
    };
  }

  taskLabel(projectId: number, key: string): string {
    const book = this.bookOf(projectId);
    const ref = book ? refOfKey(book, key) : null;
    const target = book && ref ? findTarget(book, ref) : null;
    return target ? this.targetLabel(target) : key;
  }

  isRunning(projectId: number, ref: SheetRef): boolean {
    return (this.running()[projectId] ?? []).includes(sheetKey(ref));
  }

  async ensureLoaded(projectId: number): Promise<void> {
    if (!this.isLoaded(projectId)) {
      await this.load(projectId);
    }
  }

  async load(projectId: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.projects.ensureLoaded();
      await this.loadKnowledge(this.projects.projectById(projectId));
      const saved = await this.ipc.invoke<CharacterBook | null>('character_get', { projectId });
      this.books.set({ ...this.books(), [projectId]: normalizedBook(saved) });
    } catch (cause) {
      this.error.set(toProjectError(cause));
    } finally {
      this.loading.set(false);
    }
  }

  consumeFocus(projectId: number): string | null {
    const view = this.viewOf(projectId);
    if (view.focus) {
      this.patchView(projectId, { focus: null });
    }
    return view.focus;
  }

  selectCharacter(projectId: number, characterId: string): void {
    this.patchView(projectId, { characterId, outfitId: null });
  }

  selectOutfit(projectId: number, outfitId: string): void {
    if (this.viewOf(projectId).outfitId !== outfitId) {
      this.patchView(projectId, { outfitId });
    }
  }

  setEngine(projectId: number, engine: CharacterEngineId): void {
    this.patchBook(projectId, { engine });
  }

  setStyle(projectId: number, style: CharacterStyleId): void {
    this.patchBook(projectId, { style });
  }

  addCharacter(projectId: number): void {
    const book = this.bookOf(projectId);
    if (!book) {
      return;
    }
    const taken = book.characters.map((character) => character.name);
    const [next, character] = addCharacter(book, {
      name: uniqueName(taken, this.language.translate('character.newName')),
      outfitName: this.mainOutfitName(),
      kbId: null,
      look: '',
    });
    this.commit(projectId, next);
    this.patchView(projectId, {
      characterId: character.id,
      outfitId: null,
      focus: CHARACTER_NAME_ID,
    });
  }

  importKb(projectId: number, kbIds: string[]): number {
    const book = this.bookOf(projectId);
    if (!book) {
      return 0;
    }
    const picked = this.kbOf(projectId).filter((item) => kbIds.includes(item.kbId));
    let next = book;
    let firstId: string | null = null;
    for (const item of kbCandidates(book, picked)) {
      const [updated, character] = addCharacter(next, {
        name: item.name,
        outfitName: this.mainOutfitName(),
        kbId: item.kbId,
        look: lookText(item.looks),
      });
      next = updated;
      firstId ??= character.id;
    }
    if (firstId === null) {
      return 0;
    }
    this.commit(projectId, next);
    this.patchView(projectId, { characterId: firstId, outfitId: null });
    return next.characters.length - book.characters.length;
  }

  renameCharacter(projectId: number, characterId: string, name: string): CharacterRenameResult {
    const book = this.bookOf(projectId);
    const trimmed = name.trim();
    if (!book || !trimmed) {
      return 'empty';
    }
    if (nameTaken(book, characterId, trimmed)) {
      return 'duplicate';
    }
    this.commit(
      projectId,
      updateCharacter(book, characterId, (character) => ({ ...character, name: trimmed })),
    );
    return 'ok';
  }

  setLook(projectId: number, characterId: string, look: string): void {
    this.editCharacter(projectId, characterId, { look });
  }

  setRole(projectId: number, characterId: string, role: CharacterRole): void {
    this.editCharacter(projectId, characterId, { role });
  }

  removeCharacter(projectId: number, characterId: string): void {
    const book = this.bookOf(projectId);
    if (book) {
      this.commit(projectId, removeCharacter(book, characterId));
      this.patchView(projectId, { characterId: null, outfitId: null });
    }
  }

  addOutfit(projectId: number, characterId: string): void {
    const book = this.bookOf(projectId);
    const character = book ? findCharacter(book, characterId) : null;
    if (!book || !character) {
      return;
    }
    const taken = character.outfits.map((outfit) => outfit.name);
    const name = uniqueName(taken, this.language.translate('character.outfit.desc'));
    const [next, outfit] = addOutfit(book, characterId, name);
    if (outfit) {
      this.commit(projectId, next);
      this.patchView(projectId, { outfitId: outfit.id, focus: outfitNameId(outfit.id) });
    }
  }

  renameOutfit(projectId: number, ref: SheetRef, name: string): CharacterRenameResult {
    const book = this.bookOf(projectId);
    const target = book ? findTarget(book, ref) : null;
    const trimmed = name.trim();
    if (!book || !target || !trimmed) {
      return 'empty';
    }
    const lower = trimmed.toLocaleLowerCase();
    if (
      target.character.outfits.some(
        (outfit) => outfit.id !== ref.outfitId && outfit.name.toLocaleLowerCase() === lower,
      )
    ) {
      return 'duplicate';
    }
    this.editOutfit(projectId, ref, { name: trimmed });
    return 'ok';
  }

  setOutfitDesc(projectId: number, ref: SheetRef, desc: string): void {
    this.editOutfit(projectId, ref, { desc });
  }

  setOutfitPrompt(projectId: number, ref: SheetRef, prompt: string): void {
    this.editOutfit(projectId, ref, { prompt });
  }

  removeOutfit(projectId: number, ref: SheetRef): void {
    const book = this.bookOf(projectId);
    if (book) {
      this.commit(projectId, removeOutfit(book, ref));
    }
  }

  removeVersion(projectId: number, ref: SheetRef, no: number): void {
    this.changeOutfit(projectId, ref, (outfit) => withoutVersion(outfit, no));
  }

  selectVersion(projectId: number, ref: SheetRef, no: number): void {
    this.changeOutfit(projectId, ref, (outfit) => withActive(outfit, no));
  }

  pickFile(): Promise<string | null> {
    return this.ipc.invoke<string | null>('character_sheet_pick');
  }

  sheetUrl(sheet: SheetFile): string {
    return this.ipc.mediaUrl(CHARACTER_MEDIA_SCHEME, sheet.path);
  }

  async importSheet(projectId: number, ref: SheetRef, source: SheetImportSource): Promise<boolean> {
    const request: ImportSheetRequest = { projectId, ...ref, source };
    this.setRunning(projectId, [ref], true);
    try {
      const file = await this.ipc.invoke<SheetFile>('character_sheet_import', { request });
      this.changeOutfit(projectId, ref, (outfit) => withVersion(outfit, file));
      return true;
    } catch (cause) {
      this.error.set(toProjectError(cause));
      return false;
    } finally {
      this.setRunning(projectId, [ref], false);
    }
  }

  async generate(projectId: number, refs: SheetRef[]): Promise<number> {
    const book = this.bookOf(projectId);
    const idle = refs.filter((ref) => !this.isRunning(projectId, ref));
    const sheets = book ? sheetTasks(book, idle) : [];
    if (!book || sheets.length === 0 || !(await this.engineReady(book))) {
      return 0;
    }
    return this.dispatch(projectId, sheets);
  }

  async generateSheet(projectId: number, ref: SheetRef): Promise<boolean> {
    const book = this.bookOf(projectId);
    if (!book || this.isRunning(projectId, ref)) {
      return false;
    }
    const target = findTarget(book, ref);
    const [sheet] = sheetTasks(book, [ref]);
    if (!target || !sheet) {
      this.notify('character.generate.noPrompt', {}, 'warning');
      return false;
    }
    if (!(await this.engineReady(book))) {
      return false;
    }
    this.setRunning(projectId, [ref], true);
    try {
      const file = await this.ipc.invoke<SheetFile>('character_sheet_generate', {
        projectId,
        sheet,
      });
      this.changeOutfit(projectId, ref, (outfit) => withGenerated(outfit, file));
      this.notify('character.generate.sheetDone', { name: this.targetLabel(target) }, 'success');
      return true;
    } catch (cause) {
      this.notifyFailure(projectId, ref, toProjectError(cause).detail);
      return false;
    } finally {
      this.setRunning(projectId, [ref], false);
    }
  }

  async generatePrompt(projectId: number, ref: SheetRef, styleId: string): Promise<string | null> {
    const book = this.bookOf(projectId);
    const target = book ? findTarget(book, ref) : null;
    if (!target) {
      return null;
    }
    await this.artStyles.ensureLoaded();
    if (!this.artStyles.find(styleId)) {
      this.notify('character.template.styleMissing', {}, 'danger');
      return null;
    }
    const { character, outfit } = target;
    const profile = this.kbOf(projectId).find((item) => item.kbId === character.kbId) ?? null;
    const kind = recipeKindOf(outfit);
    const input = promptInput(kind, character, outfit, profile, this.roleLabel(character));
    try {
      const result = await this.artStyles.generate({ styleId, kind, input });
      return result.prompt;
    } catch (cause) {
      this.notify(
        'character.template.generateFailed',
        { reason: toProjectError(cause).detail },
        'danger',
      );
      return null;
    }
  }

  async cancel(projectId: number): Promise<void> {
    const pipelineIds = this.runs()[projectId] ?? [];
    await Promise.all(pipelineIds.map(this.stopPipeline.bind(this)));
  }

  private async dispatch(projectId: number, sheets: CharacterSheetTask[]): Promise<number> {
    this.setRunning(projectId, sheets, true);
    const params: CharacterRunParams = { sheets };
    try {
      const snapshot = await this.pipelineStore.start(
        { kind: CHARACTER_KIND, projectId, tasks: sheets.map(taskRequestOf), params },
        this.handleEvent.bind(this, projectId),
      );
      this.trackStarted(projectId, snapshot);
      return sheets.length;
    } catch (cause) {
      this.setRunning(projectId, sheets, false);
      this.notify(
        'character.generate.startFailed',
        { reason: toProjectError(cause).detail },
        'danger',
      );
      return 0;
    }
  }

  private async engineReady(book: CharacterBook): Promise<boolean> {
    if (book.engine !== 'flow' || (await this.integration.isBrowserConnected(FLOW_SESSION_ID))) {
      return true;
    }
    this.notify('character.generate.flowNotConnected', {}, 'danger');
    return false;
  }

  private async stopPipeline(pipelineId: number): Promise<void> {
    try {
      await this.pipelineStore.cancel(pipelineId);
    } catch (cause) {
      this.notify(
        'character.generate.stopFailed',
        { reason: toProjectError(cause).detail },
        'danger',
      );
    }
  }

  private trackStarted(projectId: number, snapshot: PipelineSnapshot): void {
    if (this.finishedIds.has(snapshot.id)) {
      return;
    }
    this.addRun(projectId, snapshot.id);
    if (!this.pipelines().some((pipeline) => pipeline.id === snapshot.id)) {
      this.pipelines.set(withStarted(this.pipelines(), snapshot));
    }
  }

  private handleEvent(projectId: number, event: PipelineEvent): void {
    if (event.type === 'finished') {
      this.finish(projectId, event.pipeline);
      return;
    }
    if (event.type === 'started' && this.finishedIds.has(event.pipeline.id)) {
      return;
    }
    if (event.type === 'started') {
      this.addRun(projectId, event.pipeline.id);
    }
    this.pipelines.set(trackPipeline(this.pipelines(), event));
    if (event.type === 'task') {
      this.applyTask(projectId, event.task);
    }
  }

  private applyTask(projectId: number, task: PipelineTask): void {
    const book = this.bookOf(projectId);
    const ref = book ? refOfKey(book, task.chapterId) : null;
    if (!ref) {
      return;
    }
    if (task.status === 'completed') {
      void this.fetchResult(projectId, ref);
    }
    if (task.status === 'failed') {
      this.notifyFailure(projectId, ref, task.error);
    }
    if (task.status === 'failed' || task.status === 'cancelled') {
      this.setRunning(projectId, [ref], false);
    }
  }

  private async fetchResult(projectId: number, ref: SheetRef): Promise<void> {
    try {
      const file = await this.ipc.invoke<SheetFile | null>('character_sheet_result', {
        projectId,
        ...ref,
      });
      if (file) {
        this.changeOutfit(projectId, ref, (outfit) => withGenerated(outfit, file));
      }
    } catch (cause) {
      this.notify(
        'character.generate.resultFailed',
        { reason: toProjectError(cause).detail },
        'danger',
      );
    } finally {
      this.setRunning(projectId, [ref], false);
    }
  }

  private finish(projectId: number, pipeline: PipelineSnapshot): void {
    this.finishedIds.add(pipeline.id);
    this.pipelines.set(withoutPipeline(this.pipelines(), pipeline.id));
    this.dropRun(projectId, pipeline.id);
    this.releaseUnfinished(projectId, pipeline);
    this.announce(pipeline);
  }

  private releaseUnfinished(projectId: number, pipeline: PipelineSnapshot): void {
    const book = this.bookOf(projectId);
    if (book) {
      const pending = pipeline.tasks.filter((task) => task.status !== 'completed');
      this.setRunning(projectId, refsOfTasks(book, pending), false);
    }
  }

  private announce(pipeline: PipelineSnapshot): void {
    if (pipeline.failed > 0) {
      this.notify('character.generate.failed', { n: pipeline.failed }, 'danger');
      return;
    }
    if (pipeline.status === 'cancelled') {
      this.notify('character.generate.cancelled', {}, 'info');
      return;
    }
    this.notify('character.generate.done', { n: pipeline.done }, 'success');
  }

  private notifyFailure(projectId: number, ref: SheetRef, reason: string): void {
    const book = this.bookOf(projectId);
    const target = book ? findTarget(book, ref) : null;
    if (target) {
      const name = this.targetLabel(target);
      this.notify('character.generate.sheetFailed', { name, reason }, 'danger');
    }
  }

  private targetLabel(target: SheetTarget): string {
    const outfit = target.outfit.base
      ? this.language.translate('common.characterSheet')
      : target.outfit.name;
    return `${target.character.name} · ${outfit}`;
  }

  private addRun(projectId: number, pipelineId: number): void {
    const list = (this.runs()[projectId] ?? []).filter((id) => id !== pipelineId);
    this.runs.set({ ...this.runs(), [projectId]: [...list, pipelineId] });
  }

  private dropRun(projectId: number, pipelineId: number): void {
    const list = (this.runs()[projectId] ?? []).filter((id) => id !== pipelineId);
    this.runs.set({ ...this.runs(), [projectId]: list });
  }

  private setRunning(projectId: number, refs: SheetRef[], on: boolean): void {
    const keys = refs.map(sheetKey);
    const list = (this.running()[projectId] ?? []).filter((item) => !keys.includes(item));
    this.running.set({ ...this.running(), [projectId]: on ? [...list, ...keys] : list });
  }

  private notify(key: LanguageKey, params: LanguageParams, tone: ToastTone = 'info'): void {
    this.toasts.show(this.language.translate(key, params), tone);
  }

  private roleLabel(character: Character): string {
    const role = CHARACTER_ROLES.find((item) => item.id === character.role);
    return role ? this.language.translate(role.labelKey) : character.role;
  }

  private mainOutfitName(): string {
    return this.language.translate('character.outfit.main');
  }

  private editCharacter(
    projectId: number,
    characterId: string,
    patch: Partial<{ look: string; role: CharacterRole }>,
  ): void {
    const book = this.bookOf(projectId);
    if (book) {
      this.commit(
        projectId,
        updateCharacter(book, characterId, (character) => ({ ...character, ...patch })),
      );
    }
  }

  private editOutfit(projectId: number, ref: SheetRef, patch: Partial<CharacterOutfit>): void {
    this.changeOutfit(projectId, ref, (outfit) => ({ ...outfit, ...patch }));
  }

  private changeOutfit(
    projectId: number,
    ref: SheetRef,
    update: (outfit: CharacterOutfit) => CharacterOutfit,
  ): void {
    const book = this.bookOf(projectId);
    if (book) {
      this.commit(projectId, updateOutfit(book, ref, update));
    }
  }

  private patchBook(projectId: number, patch: Partial<CharacterBook>): void {
    const book = this.bookOf(projectId);
    if (book) {
      this.commit(projectId, { ...book, ...patch });
    }
  }

  private patchView(projectId: number, patch: Partial<CharacterView>): void {
    this.views.set({ ...this.views(), [projectId]: { ...this.viewOf(projectId), ...patch } });
  }

  private commit(projectId: number, book: CharacterBook): void {
    if (this.bookOf(projectId) === book) {
      return;
    }
    this.books.set({ ...this.books(), [projectId]: book });
    const previous = this.chains.get(projectId) ?? Promise.resolve();
    this.chains.set(projectId, previous.then(this.persist.bind(this, projectId, book)));
  }

  private async persist(projectId: number, book: CharacterBook): Promise<void> {
    try {
      await this.ipc.invoke<void>('character_save', { projectId, book });
      await this.projects.refreshModules(projectId);
    } catch (cause) {
      this.error.set(toProjectError(cause));
    }
  }

  private kbOf(projectId: number): KbCandidate[] {
    const novelId = this.projects.projectById(projectId)?.novelId ?? null;
    if (novelId === null) {
      return [];
    }
    const lang = this.knowledge.defaultLangOf(novelId);
    return this.knowledge.isLoaded(novelId, lang)
      ? knowledgeCandidates(this.knowledge.of(novelId, lang))
      : [];
  }

  private async loadKnowledge(project: ProjectSummary | undefined): Promise<void> {
    if (!project || project.novelId === null) {
      return;
    }
    try {
      await this.knowledge.ensure(project.novelId, this.knowledge.defaultLangOf(project.novelId));
    } catch {
      return;
    }
  }
}
