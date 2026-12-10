import { inject, Injectable } from '@angular/core';
import { Storybook, StorybookBeat, StorybookChapter } from '@services/models/storybook.models';
import { StorybookContextService } from '@services/production-storybook-context.service';
import { WorkflowContextService } from '@services/workflow-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { StorybookContext } from './storybook.models';
import { StorybookPlayerService } from './storybook.player.service';
import { activeChapter, beatIndexAt, beatIndexOf, beatRows } from './storybook.rules';
import { chapterTotalMs, clampIndex, drawnCount, entriesById } from './storybook.rules';
import { railRows, railSummary, stageOf, STORYBOOK_MEDIA_SCHEME } from './storybook.rules';

const STORYBOOK_STEPS = new Set(['beats', 'images']);

@Injectable({ providedIn: 'root' })
export class StorybookService {
  private readonly context = inject(StorybookContextService);
  private readonly player = inject(StorybookPlayerService);
  private readonly workflows = inject(WorkflowContextService);
  private readonly ipc = inject(DesktopIpcService);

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

  imageUrl(path: string): string {
    return this.ipc.mediaUrl(STORYBOOK_MEDIA_SCHEME, path);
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
    };
  }

  private focusIndexOf(projectId: number, chapter: StorybookChapter): number {
    if (this.player.isOn(projectId, chapter.id)) {
      return beatIndexAt(chapter.beats, this.player.state().positionMs);
    }
    return beatIndexOf(chapter.beats, this.context.viewOf(projectId).beatNo);
  }
}
