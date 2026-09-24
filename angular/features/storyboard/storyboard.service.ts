import { inject, Injectable, signal } from '@angular/core';
import { ProjectError } from '@features/project/project.models';
import { toProjectError } from '@features/project/project.rules';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { ComposeRequest, CutRequest, RenderRequest, RenderResult } from './storyboard.models';
import { Storyboard, StoryboardContext, StoryboardEngine } from './storyboard.models';
import { StoryboardFrame, StoryboardFrameRef, StoryboardScene } from './storyboard.models';
import { StoryboardView } from './storyboard.models';
import { activeChapter, appendScene, chapterOfScene, chapterRows } from './storyboard.rules';
import { editedPromptState, EMPTY_BOARD_VIEW, findScene, hasPrompt } from './storyboard.rules';
import { newScene, patchScene, pendingScenes, progressOf, removeScene } from './storyboard.rules';
import { sceneNoIn, selectedFrame, usedPanels } from './storyboard.rules';

export type SceneTask = 'compose' | 'render' | 'cut';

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
  private readonly boards = signal<Record<number, Storyboard>>({});
  private readonly views = signal<Record<number, StoryboardView>>({});
  private readonly busy = signal<Record<number, string[]>>({});
  private readonly batches = signal<Record<number, boolean>>({});

  readonly loading = signal(false);
  readonly error = signal<ProjectError | null>(null);

  boardOf(projectId: number): Storyboard | null {
    return this.boards()[projectId] ?? null;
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
      busy: this.busy()[projectId] ?? [],
      running: this.batches()[projectId] === true,
    };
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

  async ensureLoaded(projectId: number): Promise<void> {
    if (!this.boardOf(projectId)) {
      await this.load(projectId);
    }
  }

  async load(projectId: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const board = await this.ipc.invoke<Storyboard | null>('storyboard_get', { projectId });
      if (board) {
        this.boards.set({ ...this.boards(), [projectId]: board });
      }
    } catch (cause) {
      this.error.set(toProjectError(cause));
    } finally {
      this.loading.set(false);
    }
  }

  selectChapter(projectId: number, chapterId: string): void {
    this.patchView(projectId, { chapterId, frame: null });
  }

  selectFrame(projectId: number, frame: StoryboardFrameRef | null): void {
    this.patchView(projectId, { frame });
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
      this.commit(projectId, removeScene(latest, sceneId));
    }
  }

  editTitle(projectId: number, sceneId: string, title: string): void {
    if (this.sceneOf(projectId, sceneId)?.title !== title) {
      this.updateScene(projectId, sceneId, { title });
    }
  }

  editDescription(projectId: number, sceneId: string, description: string): void {
    if (this.sceneOf(projectId, sceneId)?.description !== description) {
      this.updateScene(projectId, sceneId, { description });
    }
  }

  editPrompt(projectId: number, sceneId: string, prompt: string): void {
    const scene = this.sceneOf(projectId, sceneId);
    if (scene && scene.prompt !== prompt) {
      this.updateScene(projectId, sceneId, {
        prompt,
        promptState: editedPromptState(scene, prompt),
      });
    }
  }

  async compose(projectId: number, sceneId: string): Promise<void> {
    const scene = this.sceneOf(projectId, sceneId);
    if (!scene || this.isBusy(projectId, 'compose', sceneId)) {
      return;
    }
    this.markBusy(projectId, taskKey('compose', sceneId), true);
    this.updateScene(projectId, sceneId, { promptState: 'composing' });
    try {
      const board = this.boardOf(projectId);
      const request: ComposeRequest = {
        projectId,
        sceneId,
        chapterTitle: (board && chapterOfScene(board, sceneId)?.title) ?? '',
        title: scene.title,
        description: scene.description,
      };
      const prompt = await this.ipc.invoke<string>('storyboard_compose', { request });
      this.updateScene(projectId, sceneId, {
        prompt,
        promptState: editedPromptState(scene, prompt),
      });
    } catch (cause) {
      this.updateScene(projectId, sceneId, { promptState: scene.promptState });
      this.fail('storyboard.toast.composeFailed', cause);
    } finally {
      this.markBusy(projectId, taskKey('compose', sceneId), false);
    }
  }

  async render(projectId: number, sceneId: string): Promise<void> {
    const scene = this.sceneOf(projectId, sceneId);
    if (!scene || !hasPrompt(scene) || this.isBusy(projectId, 'render', sceneId)) {
      return;
    }
    this.markBusy(projectId, taskKey('render', sceneId), true);
    this.clearSelection(projectId, sceneId);
    this.updateScene(projectId, sceneId, { sheet: { state: 'rendering', path: null }, frames: [] });
    try {
      const request: RenderRequest = {
        projectId,
        sceneId,
        prompt: scene.prompt,
        panels: usedPanels(scene.prompt),
      };
      const result = await this.ipc.invoke<RenderResult>('storyboard_render', { request });
      this.updateScene(projectId, sceneId, {
        sheet: { state: 'done', path: result.sheet },
        frames: result.frames,
        promptState: 'ready',
      });
    } catch (cause) {
      this.updateScene(projectId, sceneId, { sheet: scene.sheet, frames: scene.frames });
      this.fail('storyboard.toast.renderFailed', cause);
    } finally {
      this.markBusy(projectId, taskKey('render', sceneId), false);
    }
  }

  async cut(projectId: number, sceneId: string): Promise<void> {
    const scene = this.sceneOf(projectId, sceneId);
    if (!scene?.sheet.path || this.isBusy(projectId, 'cut', sceneId)) {
      return;
    }
    this.markBusy(projectId, taskKey('cut', sceneId), true);
    try {
      const request: CutRequest = {
        projectId,
        sceneId,
        sheet: scene.sheet.path,
        panels: usedPanels(scene.prompt),
      };
      const frames = await this.ipc.invoke<StoryboardFrame[]>('storyboard_cut', { request });
      this.clearSelection(projectId, sceneId);
      this.updateScene(projectId, sceneId, { frames });
      this.notify('storyboard.toast.cut', { n: frames.length });
    } catch (cause) {
      this.fail('storyboard.toast.cutFailed', cause);
    } finally {
      this.markBusy(projectId, taskKey('cut', sceneId), false);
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
      await this.completeScene(projectId, scene.id);
    }
    this.batches.set({ ...this.batches(), [projectId]: false });
  }

  stop(projectId: number): void {
    this.batches.set({ ...this.batches(), [projectId]: false });
  }

  private async completeScene(projectId: number, sceneId: string): Promise<void> {
    if (!hasPrompt(this.sceneOf(projectId, sceneId)!)) {
      await this.compose(projectId, sceneId);
    }
    if (this.batches()[projectId]) {
      await this.render(projectId, sceneId);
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

  private notify(key: LanguageKey, params?: LanguageParams): void {
    this.toasts.show(this.language.translate(key, params), 'success');
  }

  private fail(key: LanguageKey, cause: unknown): void {
    const detail = toProjectError(cause).detail;
    this.toasts.show(`${this.language.translate(key)} ${detail}`.trim(), 'danger');
  }
}
