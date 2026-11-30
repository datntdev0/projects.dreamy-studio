import { inject, Injectable, signal } from '@angular/core';
import { NovelKnowledgeService } from '@features/novel/novel.knowledge.service';
import { ProjectError, ProjectSummary } from '@features/project/project.models';
import { toProjectError } from '@features/project/project.rules';
import { ProjectService } from '@features/project/project.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageService } from '@shared/language/language.service';

import { knowledgeCandidates } from './character.knowledge';
// prettier-ignore
import { CharacterBook, CharacterContext, CharacterOutfit, CharacterProviderId, CharacterRenameResult, CharacterRole, CharacterView, GenerateSheetRequest, ImportSheetRequest, KbCandidate, SheetFile, SheetImportSource, SheetRef } from './character.models';
// prettier-ignore
import { activeSheet, addCharacter, addOutfit, baseOutfit, EMPTY_VIEW, findCharacter, findTarget, kbCandidates, missingSheets, nameTaken, normalizedBook, progressOf, removeCharacter, removeOutfit, roleGroups, selectedOutfit, sheetKey, uniqueName, updateCharacter, updateOutfit, withActive, withoutVersion, withVersion } from './character.rules';

export const CHARACTER_NAME_ID = 'cr-cname';

export const CHARACTER_MEDIA_SCHEME = 'dreamy-character';

export function outfitNameId(outfitId: string): string {
  return `cr-oname-${outfitId}`;
}

@Injectable({ providedIn: 'root' })
export class CharacterService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly projects = inject(ProjectService);
  private readonly knowledge = inject(NovelKnowledgeService);
  private readonly language = inject(LanguageService);
  private readonly books = signal<Record<number, CharacterBook>>({});
  private readonly views = signal<Record<number, CharacterView>>({});
  private readonly running = signal<Record<number, string[]>>({});
  private readonly chains = new Map<number, Promise<void>>();

  readonly loading = signal(false);
  readonly error = signal<ProjectError | null>(null);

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

  setProvider(projectId: number, provider: CharacterProviderId): void {
    this.patchBook(projectId, { provider });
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
    const name = uniqueName(taken, this.language.translate('character.outfit.newName'));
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

  importSheet(projectId: number, ref: SheetRef, source: SheetImportSource): Promise<boolean> {
    const request: ImportSheetRequest = { projectId, ...ref, source };
    return this.addVersion(projectId, ref, 'character_sheet_import', request);
  }

  async generate(projectId: number, refs: SheetRef[]): Promise<number> {
    let done = 0;
    for (const ref of refs) {
      if (await this.generateOne(projectId, ref)) {
        done += 1;
      }
    }
    return done;
  }

  private async generateOne(projectId: number, ref: SheetRef): Promise<boolean> {
    const request = this.requestOf(projectId, ref);
    return request ? this.addVersion(projectId, ref, 'character_sheet_generate', request) : false;
  }

  private async addVersion(
    projectId: number,
    ref: SheetRef,
    command: string,
    request: GenerateSheetRequest | ImportSheetRequest,
  ): Promise<boolean> {
    this.setRunning(projectId, ref, true);
    try {
      const file = await this.ipc.invoke<SheetFile>(command, { request });
      this.changeOutfit(projectId, ref, (outfit) => withVersion(outfit, file));
      return true;
    } catch (cause) {
      this.error.set(toProjectError(cause));
      return false;
    } finally {
      this.setRunning(projectId, ref, false);
    }
  }

  private requestOf(projectId: number, ref: SheetRef): GenerateSheetRequest | null {
    const book = this.bookOf(projectId);
    const target = book ? findTarget(book, ref) : null;
    if (!book || !target || !target.outfit.prompt.trim()) {
      return null;
    }
    const base = baseOutfit(target.character);
    return {
      projectId,
      characterId: ref.characterId,
      outfitId: ref.outfitId,
      prompt: target.outfit.prompt.trim(),
      provider: book.provider,
      referencePath: target.outfit.base ? null : (activeSheet(base)?.path ?? null),
    };
  }

  private setRunning(projectId: number, ref: SheetRef, on: boolean): void {
    const key = sheetKey(ref);
    const list = (this.running()[projectId] ?? []).filter((item) => item !== key);
    this.running.set({ ...this.running(), [projectId]: on ? [...list, key] : list });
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
    if (novelId === null || !this.knowledge.isLoaded(novelId)) {
      return [];
    }
    return knowledgeCandidates(this.knowledge.of(novelId));
  }

  private async loadKnowledge(project: ProjectSummary | undefined): Promise<void> {
    if (!project || project.novelId === null) {
      return;
    }
    try {
      await this.knowledge.ensure(project.novelId);
    } catch {
      return;
    }
  }
}
