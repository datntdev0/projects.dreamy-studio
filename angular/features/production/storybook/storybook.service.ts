import { inject, Injectable } from '@angular/core';
import { toProjectError } from '@services/models/project.models';
import { Storybook, StorybookBeat, StorybookBeatDraft } from '@services/models/storybook.models';
import { StorybookChapter, StorybookImageEngine } from '@services/models/storybook.models';
import { StorybookContextService } from '@services/production-storybook-context.service';
import { StorybookStoreService } from '@services/production-storybook-store.service';
import { WorkflowContextService } from '@services/workflow-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { createDrafts, moveStartDrafts, patchDrafts, removeDrafts } from './storybook.edit.rules';
import { splitDrafts, StorybookBeatPatch } from './storybook.edit.rules';
import { StorybookGenerationService } from './storybook.generation.service';
import { StorybookContext } from './storybook.models';
import { StorybookPlayerService } from './storybook.player.service';
import { activeChapter, beatIndexAt, beatIndexOf, beatRows } from './storybook.rules';
import { chapterTotalMs, clampIndex, drawnCount, entriesById } from './storybook.rules';
import { railRows, railSummary, stageOf, STORYBOOK_MEDIA_SCHEME } from './storybook.rules';

const STORYBOOK_STEPS = new Set(['beats', 'images']);
const STORYBOOK_CHANGED_EVENT = 'storybook-changed';

interface StorybookChangedPayload {
  projectId: number;
}

@Injectable({ providedIn: 'root' })
export class StorybookService {
  private readonly context = inject(StorybookContextService);
  private readonly player = inject(StorybookPlayerService);
  private readonly workflows = inject(WorkflowContextService);
  private readonly ipc = inject(DesktopIpcService);
  private readonly store = inject(StorybookStoreService);
  private readonly generation = inject(StorybookGenerationService);
  private readonly toasts = inject(ToastService);
  private readonly language = inject(LanguageService);
  private queue: Promise<void> = Promise.resolve();

  constructor() {
    void this.ipc.onEvent<StorybookChangedPayload>(
      STORYBOOK_CHANGED_EVENT,
      this.onChanged.bind(this),
    );
  }

  open(projectId: number): void {
    void this.context.ensureLoaded(projectId);
  }

  reload(projectId: number): void {
    void this.context.load(projectId);
  }

  contextOf(projectId: number): StorybookContext | null {
    const book = this.context.bookOf(projectId);
    return book ? this.buildContext(projectId, book) : null;
  }

  workflowStamp(projectId: number): number {
    return this.workflows
      .runs()
      .filter((run) => run.projectId === projectId)
      .flatMap((run) => run.deliverables)
      .filter((deliverable) => STORYBOOK_STEPS.has(deliverable.step)).length;
  }

  selectChapter(projectId: number, chapterId: string): void {
    const player = this.player.state();
    if (player.projectId === projectId && player.chapterId !== chapterId) {
      this.player.stop();
    }
    this.context.patchView(projectId, { chapterId, beatNo: null });
  }

  selectBeat(ctx: StorybookContext, beat: StorybookBeat): void {
    this.context.patchView(ctx.projectId, { chapterId: ctx.chapter?.id ?? null, beatNo: beat.no });
    if (ctx.chapter && this.player.isOn(ctx.projectId, ctx.chapter.id)) {
      this.player.seek(beat.startMs);
    }
  }

  stepBeat(ctx: StorybookContext, delta: number): void {
    const beats = ctx.chapter?.beats ?? [];
    const target = beats[clampIndex(ctx.focusIndex + delta, beats.length)];
    if (target) {
      this.selectBeat(ctx, target);
    }
  }

  togglePlay(ctx: StorybookContext): void {
    const chapter = ctx.chapter;
    if (!chapter) {
      return;
    }
    if (this.player.isOn(ctx.projectId, chapter.id) && ctx.stage.status === 'ready') {
      this.player.toggle();
    } else {
      void this.player.play(ctx.projectId, chapter.id, ctx.focus?.startMs ?? 0);
    }
  }

  seekRatio(ctx: StorybookContext, ratio: number): void {
    const chapter = ctx.chapter;
    if (!chapter) {
      return;
    }
    const positionMs = Math.round(ctx.stage.totalMs * Math.min(Math.max(ratio, 0), 1));
    const beat = chapter.beats[beatIndexAt(chapter.beats, positionMs)];
    this.context.patchView(ctx.projectId, { chapterId: chapter.id, beatNo: beat?.no ?? null });
    if (this.player.isOn(ctx.projectId, chapter.id)) {
      this.player.seek(positionMs);
    }
  }

  stopPlayback(): void {
    this.player.stop();
  }

  editBeat(ctx: StorybookContext, beat: StorybookBeat, patch: StorybookBeatPatch): void {
    const chapter = ctx.chapter;
    if (chapter) {
      this.enqueue(ctx.projectId, chapter, patchDrafts(chapter, beat.no, patch), beat.no);
    }
  }

  moveBeatStart(ctx: StorybookContext, beat: StorybookBeat, blockId: string): void {
    const chapter = ctx.chapter;
    const drafts = chapter ? moveStartDrafts(chapter, beat.no, blockId) : null;
    if (chapter && drafts) {
      this.enqueue(ctx.projectId, chapter, drafts, beat.no);
    }
  }

  splitBeat(ctx: StorybookContext, beat: StorybookBeat): void {
    const chapter = ctx.chapter;
    const drafts = chapter ? splitDrafts(chapter, beat.no) : null;
    if (chapter && drafts) {
      this.enqueue(ctx.projectId, chapter, drafts, beat.no + 1);
    }
  }

  removeBeat(ctx: StorybookContext, beat: StorybookBeat): void {
    const chapter = ctx.chapter;
    const drafts = chapter ? removeDrafts(chapter, beat.no) : null;
    if (chapter && drafts) {
      this.enqueue(ctx.projectId, chapter, drafts, Math.max(beat.no - 1, 1));
    }
  }

  createBeats(ctx: StorybookContext): void {
    const chapter = ctx.chapter;
    if (chapter) {
      this.enqueue(ctx.projectId, chapter, createDrafts(chapter), 1);
    }
  }

  renderBeat(ctx: StorybookContext, beat: StorybookBeat): void {
    const chapter = ctx.chapter;
    if (chapter) {
      void this.generation.render(ctx.projectId, chapter.id, beat);
    }
  }

  renderMissing(ctx: StorybookContext): void {
    if (ctx.chapter) {
      void this.generation.renderMissing(ctx.projectId, ctx.chapter);
    }
  }

  importImage(ctx: StorybookContext, beat: StorybookBeat): void {
    const chapter = ctx.chapter;
    if (chapter) {
      void this.generation.importFile(ctx.projectId, chapter.id, beat);
    }
  }

  clearImage(ctx: StorybookContext, beat: StorybookBeat): void {
    const chapter = ctx.chapter;
    if (chapter) {
      void this.generation.clear(ctx.projectId, chapter.id, beat);
    }
  }

  setEngine(engine: StorybookImageEngine): void {
    this.generation.setEngine(engine);
  }

  imageUrl(path: string): string {
    return this.ipc.mediaUrl(STORYBOOK_MEDIA_SCHEME, path);
  }

  private onChanged(payload: StorybookChangedPayload): void {
    if (this.context.bookOf(payload.projectId)) {
      this.reload(payload.projectId);
    }
  }

  private enqueue(
    projectId: number,
    chapter: StorybookChapter,
    drafts: StorybookBeatDraft[],
    focusNo: number,
  ): void {
    const run = this.saveDrafts.bind(this, projectId, chapter.id, drafts, focusNo);
    this.queue = this.queue.then(run);
  }

  private async saveDrafts(
    projectId: number,
    chapterId: string,
    drafts: StorybookBeatDraft[],
    focusNo: number,
  ): Promise<void> {
    try {
      const saved = await this.store.storybookSave(projectId, chapterId, drafts);
      this.context.replaceChapter(projectId, saved);
      this.context.patchView(projectId, { chapterId, beatNo: focusNo });
    } catch (cause) {
      const detail = toProjectError(cause).detail;
      this.toasts.show(
        `${this.language.translate('storybook.toast.saveFailed')} ${detail}`,
        'danger',
      );
    }
  }

  private buildContext(projectId: number, book: Storybook): StorybookContext {
    const chapter = activeChapter(book, this.context.viewOf(projectId));
    const rail = railRows(book, chapter?.id ?? null);
    const focusIndex = chapter ? this.focusIndexOf(projectId, chapter) : 0;
    const focus = chapter?.beats[focusIndex] ?? null;
    const on = chapter !== null && this.player.isOn(projectId, chapter.id);
    return {
      projectId,
      loading: this.context.isLoading(projectId),
      rail,
      railSummary: railSummary(rail),
      chapter,
      beats: chapter ? beatRows(chapter, focusIndex) : [],
      focus,
      focusIndex,
      drawn: chapter ? drawnCount(chapter) : 0,
      stage: stageOf(this.player.state(), on, chapter ? chapterTotalMs(chapter) : 0, focus),
      entries: entriesById(book.entries),
      generation: this.generation.generationOf(projectId, chapter?.id ?? null),
    };
  }

  private focusIndexOf(projectId: number, chapter: StorybookChapter): number {
    if (this.player.isOn(projectId, chapter.id)) {
      return beatIndexAt(chapter.beats, this.player.state().positionMs);
    }
    return beatIndexOf(chapter.beats, this.context.viewOf(projectId).beatNo);
  }
}
