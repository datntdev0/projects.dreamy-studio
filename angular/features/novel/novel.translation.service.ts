import { inject, Injectable, signal } from '@angular/core';
import { ChapterRow, DictChange, DictDraft, NovelTranslation } from '@services/models/novel.models';
import { TargetLang, translatedCount } from '@services/models/novel.models';
import { TranslationWarning, TranslationWrite } from '@services/models/novel.models';
import { PipelineSnapshot } from '@services/models/pipeline.models';
import { NovelContextService } from '@services/novel-context.service';
import { watchWorkspacePath, WorkspaceContextService } from '@services/workspace-context.service';

import { ParagraphSaveResult, TranslationStatus } from './novel.models';
import { clampSeq, normalizeParagraphText } from './novel.rules';
import { NovelService } from './novel.service';
import { TranslationStep, TranslationView } from './novel.translation.models';
import { chapterStatus, EMPTY_VIEW, reviewCount } from './novel.translation.rules';

function collectProgress(progress: Record<string, number>, pipeline: PipelineSnapshot): void {
  for (const task of pipeline.tasks) {
    if (task.status === 'running') {
      progress[task.chapterId] = task.progress;
    }
  }
}

function collectQueued(queued: string[], pipeline: PipelineSnapshot): void {
  for (const task of pipeline.tasks) {
    if (task.status === 'queued' && !queued.includes(task.chapterId)) {
      queued.push(task.chapterId);
    }
  }
}

function hasWarningId(warningId: string, warning: TranslationWarning): boolean {
  return warning.id === warningId;
}

function hasEntryId(id: number, entry: { id: number }): boolean {
  return entry.id === id;
}

@Injectable({ providedIn: 'root' })
export class NovelTranslationService {
  private readonly context = inject(NovelContextService).translation;
  private readonly novels = inject(NovelService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly views = signal<Record<number, TranslationView>>({});

  readonly loading = this.context.loading;
  readonly error = this.context.error;
  readonly running = this.context.running;
  readonly finished = this.context.finished;

  constructor() {
    watchWorkspacePath(this.workspace.current, this.resetViews.bind(this));
  }

  targetOf(novelId: number): TargetLang {
    const targets = this.context.targetsOf(novelId);
    const wanted = this.viewOf(novelId).target;
    return wanted !== null && targets.includes(wanted) ? wanted : (targets[0] ?? 'VI');
  }

  of(novelId: number, target: TargetLang = this.targetOf(novelId)): NovelTranslation {
    return this.context.of(novelId, target);
  }

  viewOf(novelId: number): TranslationView {
    return this.views()[novelId] ?? EMPTY_VIEW;
  }

  progressOf(novelId: number, target: TargetLang = this.targetOf(novelId)): Record<string, number> {
    const progress: Record<string, number> = {};
    this.context.translationsOf(novelId, target).forEach(collectProgress.bind(null, progress));
    return progress;
  }

  queuedOf(novelId: number, target: TargetLang = this.targetOf(novelId)): string[] {
    const queued: string[] = [];
    this.context.translationsOf(novelId, target).forEach(collectQueued.bind(null, queued));
    return queued;
  }

  isTranslating(novelId: number): boolean {
    return this.context.isTranslating(novelId);
  }

  isAnalyzing(novelId: number): boolean {
    return this.context.isAnalyzing(novelId);
  }

  statusOf(
    novelId: number,
    chapterId: string,
    target: TargetLang = this.targetOf(novelId),
  ): TranslationStatus {
    return chapterStatus(
      this.of(novelId, target),
      chapterId,
      Object.keys(this.progressOf(novelId, target)),
      this.queuedOf(novelId, target),
    );
  }

  reviewCountOf(novelId: number): number {
    return reviewCount(this.of(novelId).warnings);
  }

  translatedCountOf(novelId: number): number {
    return translatedCount(this.of(novelId));
  }

  warningsOf(novelId: number): TranslationWarning[] {
    return this.of(novelId).warnings;
  }

  titleOf(
    novelId: number,
    chapterId: string,
    target: TargetLang = this.targetOf(novelId),
  ): string | null {
    return this.of(novelId, target).chapters[chapterId]?.title || null;
  }

  ensure(novelId: number, target: TargetLang = this.targetOf(novelId)): Promise<void> {
    return this.context.ensure(novelId, target);
  }

  load(novelId: number, target: TargetLang = this.targetOf(novelId)): Promise<void> {
    return this.context.load(novelId, target);
  }

  reload(novelId: number): Promise<void> {
    return this.context.reload(novelId);
  }

  clear(novelId: number): Promise<void> {
    return this.context.clear(novelId);
  }

  setTarget(novelId: number, target: TargetLang): void {
    this.patchView(novelId, { target, seq: 1 });
    void this.ensure(novelId, target);
  }

  setStep(novelId: number, step: TranslationStep): void {
    this.patchView(novelId, { step });
  }

  setSeq(novelId: number, seq: number): void {
    this.patchView(novelId, { seq: clampSeq(seq, this.novels.chaptersOf(novelId).length) });
  }

  focusPassage(novelId: number, seq: number, n: number | null): void {
    this.patchView(novelId, { step: 'result', seq, focus: n });
  }

  consumeFocus(novelId: number): number | null {
    const target = this.viewOf(novelId).focus;
    this.patchView(novelId, { focus: null });
    return target;
  }

  consumeEntry(novelId: number): boolean {
    const wanted = this.viewOf(novelId).newEntry;
    this.patchView(novelId, { newEntry: false });
    return wanted;
  }

  saveGuidelines(novelId: number, text: string): Promise<boolean> {
    return this.context.saveGuidelines(novelId, this.targetOf(novelId), text);
  }

  writeChapter(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    input: TranslationWrite,
  ): Promise<void> {
    return this.context.writeChapter(novelId, target, chapterId, input);
  }

  patchChapter(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    input: TranslationWrite,
  ): Promise<void> {
    return this.context.patchChapter(novelId, target, chapterId, input);
  }

  refreshWarnings(novelId: number, target: TargetLang): Promise<void> {
    return this.context.refreshWarnings(novelId, target);
  }

  addEntry(novelId: number, draft: DictDraft): Promise<DictChange> {
    return this.context.addEntry(novelId, this.targetOf(novelId), draft);
  }

  dictCounts(novelId: number): Promise<Record<number, number>> {
    return this.context.dictCounts(novelId, this.targetOf(novelId));
  }

  async updateEntry(
    novelId: number,
    id: number,
    patch: Partial<DictDraft>,
  ): Promise<DictChange | null> {
    const target = this.targetOf(novelId);
    if (!this.of(novelId, target).dict.some(hasEntryId.bind(null, id))) {
      return null;
    }
    return this.context.updateEntry(novelId, target, id, patch);
  }

  removeEntry(novelId: number, id: number): Promise<void> {
    return this.context.removeEntry(novelId, this.targetOf(novelId), id);
  }

  async saveParagraph(
    novelId: number,
    chapterId: string,
    n: number,
    text: string,
  ): Promise<ParagraphSaveResult> {
    const target = this.targetOf(novelId);
    const passage = this.of(novelId, target).chapters[chapterId]?.passages[n];
    const value = normalizeParagraphText(text);
    if (!passage) {
      return 'idle';
    }
    if (!value) {
      return 'empty';
    }
    if (value === passage.text) {
      return 'unchanged';
    }
    await this.context.savePassage(novelId, target, chapterId, n, value);
    return 'saved';
  }

  async setNote(novelId: number, chapterId: string, n: number, text: string): Promise<void> {
    const target = this.targetOf(novelId);
    const passage = this.of(novelId, target).chapters[chapterId]?.passages[n];
    const value = text.trim();
    if (passage && value !== passage.note) {
      await this.context.saveNote(novelId, target, chapterId, n, value);
    }
  }

  translate(
    novelId: number,
    chapterIds: string[],
    target: TargetLang = this.targetOf(novelId),
  ): Promise<number> {
    return this.context.translate(novelId, chapterIds, target);
  }

  async dismissWarning(novelId: number, warningId: string): Promise<void> {
    const target = this.targetOf(novelId);
    const warning = this.of(novelId, target).warnings.find(hasWarningId.bind(null, warningId));
    if (!warning) {
      return;
    }
    if (warning.kind === 'note') {
      await this.setNote(novelId, warning.chapterId, warning.n, '');
      return;
    }
    await this.context.dismissWarning(novelId, target, warning);
  }

  cancelPipeline(pipelineId: number): Promise<void> {
    return this.context.cancelPipeline(pipelineId);
  }

  cancelNovel(novelId: number): Promise<void> {
    return this.context.cancelNovel(novelId);
  }

  startAnalysis(novelId: number, lang: string, batches: ChapterRow[][]): Promise<number> {
    return this.context.startAnalysis(novelId, lang, batches);
  }

  private patchView(novelId: number, patch: Partial<TranslationView>): void {
    this.views.set({ ...this.views(), [novelId]: { ...this.viewOf(novelId), ...patch } });
  }

  private resetViews(): void {
    this.views.set({});
  }
}
