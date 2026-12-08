import { inject, Injectable, signal } from '@angular/core';
import { ProjectError } from '@services/models/project.models';
import { toProjectError } from '@services/models/project.models';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { PromptContextService } from '@services/prompt-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { HifiLookbookWire } from './storyboard.hifi.models';
import { EMPTY_LOOKBOOK, locationBaseImage } from './storyboard.hifi.rules';
import { AssetPick, RenderRequest, RenderResult } from './storyboard.models';
import { Storyboard, StoryboardCharacter, StoryboardContext } from './storyboard.models';
import { StoryboardEngine, StoryboardFrameRef } from './storyboard.models';
import { StoryboardScene, StoryboardTab, StoryboardView } from './storyboard.models';
import { activeChapter, appendScene, chapterRows, clearedBoard } from './storyboard.rules';
import { editedStale, EMPTY_BOARD_VIEW, findScene, sceneFigures } from './storyboard.rules';
import { hasDescription, newScene, patchScene, pendingScenes } from './storyboard.rules';
import { normalizedBoard, progressOf, removeScene, sceneNoIn } from './storyboard.rules';
import { castPatch, withOutfit } from './storyboard.rules';
import { selectedFrame, sheetPromptValues, storyboardCharacters } from './storyboard.rules';
import { withUnitTitles } from './storyboard.rules';
import { selectedScene } from './storyboard.rules';

export type SceneTask = 'render';

export const STORYBOARD_MEDIA_SCHEME = 'dreamy-storyboard';

function newSceneId(): string {
  return `s-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function taskKey(task: SceneTask, sceneId: string): string {
  return `${task}:${sceneId}`;
}

@Injectable({ providedIn: 'root' })
export class StoryboardService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly language = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly dialogs = inject(DialogService);
  private readonly scripting = inject(ScriptingContextService);
  private readonly prompts = inject(PromptContextService);
  private readonly boards = signal<Record<number, Storyboard>>({});
  private readonly books = signal<Record<number, HifiLookbookWire>>({});
  private readonly views = signal<Record<number, StoryboardView>>({});
  private readonly busy = signal<Record<number, string[]>>({});
  private readonly batches = signal<Record<number, boolean>>({});

  readonly loading = signal(false);
  readonly error = signal<ProjectError | null>(null);

  boardOf(projectId: number): Storyboard | null {
    const board = this.boards()[projectId] ?? null;
    const units = this.scripting.scriptOf(projectId)?.units;
    return board && units ? withUnitTitles(board, units) : board;
  }

  bookOf(projectId: number): HifiLookbookWire {
    return this.books()[projectId] ?? EMPTY_LOOKBOOK;
  }

  async reloadLookbook(projectId: number): Promise<void> {
    const book = await this.fetchBook(projectId);
    this.books.update((books) => ({ ...books, [projectId]: book }));
  }

  viewOf(projectId: number): StoryboardView {
    return this.views()[projectId] ?? EMPTY_BOARD_VIEW;
  }

  contextOf(projectId: number): StoryboardContext | null {
    const board = this.boardOf(projectId);
    if (!board) {
      return null;
    }
    const view = this.viewOf(projectId);
    const chapter = activeChapter(board, view.chapterId);
    return {
      projectId,
      board,
      rows: chapterRows(board, chapter),
      chapter,
      progress: chapter ? progressOf(chapter) : null,
      selected: selectedFrame(board, view.frame),
      activeScene: selectedScene(board, view),
      busy: this.busy()[projectId] ?? [],
      running: this.batches()[projectId] === true,
    };
  }

  charactersOf(projectId: number): StoryboardCharacter[] {
    return storyboardCharacters(this.scripting.castOf(projectId));
  }

  mediaUrl(path: string): string {
    return this.ipc.mediaUrl(STORYBOARD_MEDIA_SCHEME, path);
  }

  setEngine(projectId: number, engine: StoryboardEngine): void {
    const board = this.boardOf(projectId);
    if (board && board.engine !== engine) {
      this.commit(projectId, { ...board, engine });
    }
  }

  sceneOf(projectId: number, sceneId: string): StoryboardScene | null {
    const board = this.boardOf(projectId);
    return board ? findScene(board, sceneId) : null;
  }

  isBusy(projectId: number, task: SceneTask, sceneId: string): boolean {
    return (this.busy()[projectId] ?? []).includes(taskKey(task, sceneId));
  }

  isWorking(projectId: number): boolean {
    return (this.busy()[projectId] ?? []).length > 0 || this.batches()[projectId] === true;
  }

  async clear(projectId: number): Promise<void> {
    if (!this.boardOf(projectId)) {
      await this.load(projectId);
    }
    const board = this.boardOf(projectId);
    if (!board) {
      return;
    }
    const cleared = clearedBoard(board);
    await this.ipc.invoke('storyboard_save', { projectId, board: cleared });
    this.boards.set({ ...this.boards(), [projectId]: cleared });
    this.patchView(projectId, { scene: null, frame: null, focus: null });
  }

  async ensureLoaded(projectId: number): Promise<void> {
    const pending: Promise<void>[] = [
      this.scripting.ensureLoaded(projectId),
      this.prompts.ensureLoaded(),
    ];
    if (!this.boardOf(projectId)) {
      pending.push(this.load(projectId));
    }
    if (!this.books()[projectId]) {
      pending.push(this.reloadLookbook(projectId));
    }
    await Promise.all(pending);
  }

  async load(projectId: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const board = await this.ipc.invoke<Storyboard | null>('storyboard_get', { projectId });
      if (board) {
        this.boards.set({ ...this.boards(), [projectId]: normalizedBoard(board) });
      }
    } catch (cause) {
      this.error.set(toProjectError(cause));
    } finally {
      this.loading.set(false);
    }
  }

  selectTab(projectId: number, tab: StoryboardTab): void {
    this.patchView(projectId, { tab });
  }

  selectChapter(projectId: number, chapterId: string): void {
    this.patchView(projectId, { chapterId, scene: null, frame: null });
  }

  selectScene(projectId: number, sceneId: string | null): void {
    const view = this.viewOf(projectId);
    if (view.scene !== sceneId || (view.frame && view.frame.sceneId !== sceneId)) {
      const frame = view.frame?.sceneId === sceneId ? view.frame : null;
      this.patchView(projectId, { scene: sceneId, frame });
    }
  }

  selectFrame(projectId: number, frame: StoryboardFrameRef | null): void {
    this.patchView(projectId, frame ? { scene: frame.sceneId, frame } : { frame });
  }

  consumeFocus(projectId: number): string | null {
    const focus = this.viewOf(projectId).focus;
    if (focus) {
      this.patchView(projectId, { focus: null });
    }
    return focus;
  }

  addScene(projectId: number, chapterId: string): void {
    const board = this.boardOf(projectId);
    if (board) {
      const scene = newScene(newSceneId());
      this.commit(projectId, appendScene(board, chapterId, scene));
      this.patchView(projectId, { focus: scene.id });
    }
  }

  async removeScene(projectId: number, sceneId: string): Promise<void> {
    const board = this.boardOf(projectId);
    if (!board || !findScene(board, sceneId)) {
      return;
    }
    const confirmed = await this.dialogs.ask({
      title: this.language.translate('storyboard.remove.title', { no: sceneNoIn(board, sceneId) }),
      message: this.language.translate('storyboard.remove.message'),
      confirmLabel: this.language.translate('storyboard.remove.confirm'),
      confirmIcon: 'trash',
      tone: 'danger',
    });
    const latest = this.boardOf(projectId);
    if (confirmed && latest) {
      this.clearSelection(projectId, sceneId);
      if (this.viewOf(projectId).scene === sceneId) {
        this.selectScene(projectId, null);
      }
      this.commit(projectId, removeScene(latest, sceneId));
    }
  }

  editTitle(projectId: number, sceneId: string, title: string): void {
    if (this.sceneOf(projectId, sceneId)?.title !== title) {
      this.updateScene(projectId, sceneId, { title });
    }
  }

  editDescription(projectId: number, sceneId: string, description: string): void {
    const scene = this.sceneOf(projectId, sceneId);
    if (scene && scene.description !== description) {
      this.updateScene(projectId, sceneId, { description, stale: editedStale(scene) });
    }
  }

  setSetting(projectId: number, sceneId: string, pick: AssetPick | null): void {
    this.updateScene(projectId, sceneId, { setting: pick });
  }

  setOutfit(projectId: number, sceneId: string, characterId: string, pick: AssetPick | null): void {
    const scene = this.sceneOf(projectId, sceneId);
    if (scene) {
      this.updateScene(projectId, sceneId, {
        outfits: withOutfit(scene.outfits, characterId, pick),
      });
    }
  }

  setSceneCast(projectId: number, sceneId: string, cast: string[]): void {
    const scene = this.sceneOf(projectId, sceneId);
    if (scene) {
      this.updateScene(projectId, sceneId, castPatch(scene, cast));
    }
  }

  editPrompt(projectId: number, sceneId: string, prompt: string): void {
    if (this.sceneOf(projectId, sceneId)?.prompt !== prompt) {
      this.updateScene(projectId, sceneId, { prompt });
    }
  }

  async generatePrompt(projectId: number, sceneId: string): Promise<void> {
    const scene = this.sceneOf(projectId, sceneId);
    if (scene && hasDescription(scene)) {
      await this.prompts.ensureLoaded();
      this.updateScene(projectId, sceneId, { prompt: this.buildPrompt(projectId, scene) });
    }
  }

  async render(projectId: number, sceneId: string): Promise<void> {
    const scene = this.sceneOf(projectId, sceneId);
    if (!scene || !hasDescription(scene) || this.isBusy(projectId, 'render', sceneId)) {
      return;
    }
    this.markBusy(projectId, taskKey('render', sceneId), true);
    this.clearSelection(projectId, sceneId);
    const prompt = scene.prompt.trim() || this.buildPrompt(projectId, scene);
    this.updateScene(projectId, sceneId, {
      prompt,
      sheet: { state: 'rendering', path: null },
      frames: [],
    });
    try {
      const description = scene.description.trim();
      const request: RenderRequest = {
        projectId,
        sceneId,
        description,
        prompt,
        characters: sceneFigures(scene, this.charactersOf(projectId)),
        references: this.locationReferences(projectId, scene),
      };
      const result = await this.ipc.invoke<RenderResult>('storyboard_render', { request });
      this.updateScene(projectId, sceneId, {
        sheet: { state: 'done', path: result.sheet },
        frames: result.frames,
        stale: false,
      });
    } catch (cause) {
      this.updateScene(projectId, sceneId, { sheet: scene.sheet, frames: scene.frames });
      this.fail('storyboard.toast.renderFailed', cause);
    } finally {
      this.markBusy(projectId, taskKey('render', sceneId), false);
    }
  }

  async generateChapter(projectId: number): Promise<void> {
    const ctx = this.contextOf(projectId);
    if (!ctx?.chapter || ctx.running) {
      return;
    }
    this.batches.set({ ...this.batches(), [projectId]: true });
    for (const scene of pendingScenes(ctx.chapter)) {
      if (!this.batches()[projectId]) {
        break;
      }
      await this.render(projectId, scene.id);
    }
    this.batches.set({ ...this.batches(), [projectId]: false });
  }

  stop(projectId: number): void {
    this.batches.set({ ...this.batches(), [projectId]: false });
  }

  private buildPrompt(projectId: number, scene: StoryboardScene): string {
    const hasLocation = this.locationReferences(projectId, scene).length > 0;
    return this.prompts.render(
      'storyboard.sheet',
      sheetPromptValues(scene, this.charactersOf(projectId), hasLocation),
    );
  }

  private locationReferences(projectId: number, scene: StoryboardScene): string[] {
    const image = locationBaseImage(this.bookOf(projectId), scene);
    return image ? [image] : [];
  }

  private async fetchBook(projectId: number): Promise<HifiLookbookWire> {
    try {
      const book = await this.ipc.invoke<HifiLookbookWire | null>('lookbook_get', { projectId });
      return book ?? EMPTY_LOOKBOOK;
    } catch {
      return EMPTY_LOOKBOOK;
    }
  }

  private clearSelection(projectId: number, sceneId: string): void {
    if (this.viewOf(projectId).frame?.sceneId === sceneId) {
      this.patchView(projectId, { frame: null });
    }
  }

  private updateScene(projectId: number, sceneId: string, patch: Partial<StoryboardScene>): void {
    const board = this.boardOf(projectId);
    if (!board) {
      return;
    }
    this.commit(projectId, patchScene(board, sceneId, patch));
  }

  private commit(projectId: number, board: Storyboard): void {
    this.boards.set({ ...this.boards(), [projectId]: board });
    void this.ipc.invoke('storyboard_save', { projectId, board }).catch(this.failSave.bind(this));
  }

  private failSave(cause: unknown): void {
    this.fail('storyboard.toast.saveFailed', cause);
  }

  private markBusy(projectId: number, key: string, on: boolean): void {
    const current = (this.busy()[projectId] ?? []).filter((item) => item !== key);
    this.busy.set({ ...this.busy(), [projectId]: on ? [...current, key] : current });
  }

  private patchView(projectId: number, patch: Partial<StoryboardView>): void {
    this.views.set({ ...this.views(), [projectId]: { ...this.viewOf(projectId), ...patch } });
  }

  private fail(key: LanguageKey, cause: unknown): void {
    const detail = toProjectError(cause).detail;
    this.toasts.show(`${this.language.translate(key)} ${detail}`.trim(), 'danger');
  }
}
