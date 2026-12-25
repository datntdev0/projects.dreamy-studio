import { signal } from '@angular/core';

import { chapterBatchLabel, chapterTag } from '../models/novel.models';
import { ChapterRow, DictChange, DictDraft, emptyTranslation } from '../models/novel.models';
import { fromWireChapter, NovelSummary } from '../models/novel.models';
import { fromWireTranslation, fromWireWarnings, NovelError } from '../models/novel.models';
import { NovelTranslation, replaceEntry, TargetLang, targetsOf } from '../models/novel.models';
import { toNovelError, TranslationWarning, TranslationWrite } from '../models/novel.models';
import { WireChapter, withoutEntry } from '../models/novel.models';
import { PipelineEvent, PipelineSnapshot, PipelineTask } from '../models/pipeline.models';
import { SubtaskRequest, TaskRequest } from '../models/pipeline.models';
import { trackPipeline, withoutPipeline } from '../models/pipeline.models';
import { NovelStoreService } from '../novel-store.service';
import { PipelineStoreService } from '../pipeline-store.service';

const EMPTY = emptyTranslation();

export interface NovelSource {
  novelById(id: number): NovelSummary | undefined;
  chaptersOf(novelId: number): ChapterRow[];
  loadChapters(novelId: number): Promise<ChapterRow[]>;
  load(): Promise<void>;
}

export const ANALYSIS_KIND = 'analysis';

function storeKey(novelId: number, target: TargetLang): string {
  return `${novelId}:${target}`;
}

function toTask(chapterId: string): TaskRequest {
  return { chapterId, passage: null };
}

function toChapterSubtask(row: ChapterRow): SubtaskRequest {
  return { id: row.id, label: row.title ? `${chapterTag(row)} ${row.title}` : chapterTag(row) };
}

function toAnalysisTask(batch: ChapterRow[]): TaskRequest {
  return {
    chapterId: batch[0].id,
    label: chapterBatchLabel(batch),
    subtasks: batch.map(toChapterSubtask),
  };
}

function isTranslationOf(novelId: number, pipeline: PipelineSnapshot): boolean {
  return pipeline.novelId === novelId && pipeline.kind !== ANALYSIS_KIND;
}

function isAnalysisOf(novelId: number, pipeline: PipelineSnapshot): boolean {
  return pipeline.novelId === novelId && pipeline.kind === ANALYSIS_KIND;
}

function hasPipelineId(pipelineId: number, pipeline: PipelineSnapshot): boolean {
  return pipeline.id === pipelineId;
}

export class NovelTranslationCache {
  private readonly store = signal<Record<string, NovelTranslation>>({});
  private readonly activePipelines = signal<PipelineSnapshot[]>([]);
  private readonly busy = signal(false);
  private readonly failure = signal<NovelError | null>(null);
  private readonly lastFinished = signal<PipelineSnapshot | null>(null);
  private tickets: Record<string, number> = {};

  readonly loading = this.busy.asReadonly();
  readonly error = this.failure.asReadonly();
  readonly running = this.activePipelines.asReadonly();
  readonly finished = this.lastFinished.asReadonly();

  constructor(
    private readonly novelStore: NovelStoreService,
    private readonly pipelines: PipelineStoreService,
    private readonly novels: NovelSource,
  ) {}

  targetsOf(novelId: number): TargetLang[] {
    return targetsOf(this.novels.novelById(novelId)?.lang);
  }

  of(novelId: number, target: TargetLang): NovelTranslation {
    return this.store()[storeKey(novelId, target)] ?? EMPTY;
  }

  isLoaded(novelId: number, target: TargetLang): boolean {
    return this.store()[storeKey(novelId, target)] !== undefined;
  }

  isTranslating(novelId: number): boolean {
    return this.running().some(isTranslationOf.bind(null, novelId));
  }

  isAnalyzing(novelId: number): boolean {
    return this.running().some(isAnalysisOf.bind(null, novelId));
  }

  translationsOf(novelId: number, target: TargetLang): PipelineSnapshot[] {
    const out: PipelineSnapshot[] = [];
    for (const pipeline of this.running()) {
      if (isTranslationOf(novelId, pipeline) && pipeline.target === target) {
        out.push(pipeline);
      }
    }
    return out;
  }

  async ensure(novelId: number, target: TargetLang): Promise<void> {
    if (!this.isLoaded(novelId, target)) {
      await this.load(novelId, target);
    }
  }

  async reload(novelId: number): Promise<void> {
    const loaded: Promise<void>[] = [];
    for (const target of this.targetsOf(novelId)) {
      if (this.isLoaded(novelId, target)) {
        loaded.push(this.load(novelId, target));
      }
    }
    await Promise.all(loaded);
  }

  async clear(novelId: number): Promise<void> {
    await this.novelStore.translationClear(novelId);
    await Promise.all([this.reload(novelId), this.novels.load()]);
  }

  async load(novelId: number, target: TargetLang): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      await this.fetch(novelId, target);
    } catch (cause) {
      this.failure.set(toNovelError(cause));
    } finally {
      this.busy.set(false);
    }
  }

  async refresh(novelId: number, target: TargetLang): Promise<void> {
    try {
      await this.fetch(novelId, target);
    } catch (cause) {
      this.failure.set(toNovelError(cause));
    }
  }

  async refreshWarnings(novelId: number, target: TargetLang): Promise<void> {
    const list = await this.novelStore.translationWarnings(novelId, target);
    const current = this.of(novelId, target);
    const warnings = fromWireWarnings(list, this.novels.chaptersOf(novelId));
    this.storeTranslation(novelId, target, { ...current, warnings });
  }

  async saveGuidelines(novelId: number, target: TargetLang, text: string): Promise<boolean> {
    const changed = await this.novelStore.translationGuidelinesSave(novelId, target, text);
    if (changed) {
      const current = this.of(novelId, target);
      this.storeTranslation(novelId, target, { ...current, guidelines: text.trim() });
    }
    return changed;
  }

  async writeChapter(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    input: TranslationWrite,
  ): Promise<void> {
    await this.patchChapter(novelId, target, chapterId, input);
    await this.refreshWarnings(novelId, target);
  }

  async patchChapter(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    input: TranslationWrite,
  ): Promise<void> {
    const existed = this.of(novelId, target).chapters[chapterId] !== undefined;
    const chapter = await this.novelStore.translationChapterWrite(
      novelId,
      target,
      chapterId,
      input,
    );
    if (chapter === null) {
      this.dropChapter(novelId, target, chapterId);
    } else {
      this.storeChapter(novelId, target, chapterId, chapter);
    }
    if (existed !== (chapter !== null)) {
      void this.novels.load();
    }
  }

  async addEntry(novelId: number, target: TargetLang, draft: DictDraft): Promise<DictChange> {
    const change = await this.novelStore.translationDictAdd(novelId, target, draft);
    const current = this.of(novelId, target);
    this.storeTranslation(novelId, target, { ...current, dict: [...current.dict, change.entry] });
    await this.refreshWarnings(novelId, target);
    return change;
  }

  async updateEntry(
    novelId: number,
    target: TargetLang,
    id: number,
    patch: Partial<DictDraft>,
  ): Promise<DictChange> {
    const change = await this.novelStore.translationDictUpdate(novelId, id, patch);
    const current = this.of(novelId, target);
    this.storeTranslation(novelId, target, {
      ...current,
      dict: replaceEntry(current.dict, change.entry),
    });
    await this.refreshWarnings(novelId, target);
    return change;
  }

  async removeEntry(novelId: number, target: TargetLang, id: number): Promise<void> {
    await this.novelStore.translationDictDelete(novelId, id);
    const current = this.of(novelId, target);
    this.storeTranslation(novelId, target, { ...current, dict: withoutEntry(current.dict, id) });
    await this.refreshWarnings(novelId, target);
  }

  dictCounts(novelId: number, target: TargetLang): Promise<Record<number, number>> {
    return this.novelStore.translationDictCounts(novelId, target);
  }

  async savePassage(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    n: number,
    text: string,
  ): Promise<void> {
    const chapter = await this.novelStore.translationPassageSave(
      novelId,
      target,
      chapterId,
      n,
      text,
    );
    this.storeChapter(novelId, target, chapterId, chapter);
    await this.refreshWarnings(novelId, target);
  }

  async saveNote(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    n: number,
    text: string,
  ): Promise<void> {
    const chapter = await this.novelStore.translationNoteSave(novelId, target, chapterId, n, text);
    this.storeChapter(novelId, target, chapterId, chapter);
    await this.refreshWarnings(novelId, target);
  }

  async dismissWarning(
    novelId: number,
    target: TargetLang,
    warning: TranslationWarning,
  ): Promise<void> {
    if (warning.kind === 'note') {
      await this.saveNote(novelId, target, warning.chapterId, warning.n, '');
      return;
    }
    const chapter = await this.novelStore.translationWarningDismiss(
      novelId,
      target,
      warning.kind,
      warning,
    );
    this.storeChapter(novelId, target, warning.chapterId, chapter);
    await this.refreshWarnings(novelId, target);
  }

  async translate(novelId: number, chapterIds: string[], target: TargetLang): Promise<number> {
    const snapshot = await this.pipelines.start(
      { novelId, target, tasks: chapterIds.map(toTask) },
      this.handlePipelineEvent.bind(this),
    );
    return snapshot.id;
  }

  async startAnalysis(novelId: number, lang: string, batches: ChapterRow[][]): Promise<number> {
    const snapshot = await this.pipelines.start(
      { kind: ANALYSIS_KIND, novelId, lang, tasks: batches.map(toAnalysisTask) },
      this.handlePipelineEvent.bind(this),
    );
    return snapshot.id;
  }

  async cancelPipeline(pipelineId: number): Promise<void> {
    await this.pipelines.cancel(pipelineId);
  }

  async cancelNovel(novelId: number): Promise<void> {
    for (const pipeline of this.running()) {
      if (isTranslationOf(novelId, pipeline)) {
        await this.cancelPipeline(pipeline.id);
      }
    }
  }

  reset(): void {
    this.store.set({});
    this.activePipelines.set([]);
    this.tickets = {};
    this.busy.set(false);
    this.failure.set(null);
  }

  private async fetch(novelId: number, target: TargetLang): Promise<void> {
    const key = storeKey(novelId, target);
    const ticket = (this.tickets[key] ?? 0) + 1;
    this.tickets[key] = ticket;
    const wire = await this.novelStore.translationGet(novelId, target);
    await this.novels.loadChapters(novelId);
    if (this.tickets[key] === ticket) {
      this.storeTranslation(
        novelId,
        target,
        fromWireTranslation(wire, this.novels.chaptersOf(novelId)),
      );
    }
  }

  private handlePipelineEvent(event: PipelineEvent): void {
    if (event.type === 'finished') {
      void this.finishPipeline(event.pipeline);
      return;
    }
    const owner =
      event.type === 'task'
        ? this.running().find(hasPipelineId.bind(null, event.pipelineId))
        : undefined;
    this.activePipelines.set(trackPipeline(this.running(), event));
    if (event.type === 'task') {
      this.refreshCompleted(owner, event.task);
    }
  }

  private refreshCompleted(owner: PipelineSnapshot | undefined, task: PipelineTask): void {
    if (
      owner &&
      owner.novelId !== null &&
      owner.kind !== ANALYSIS_KIND &&
      task.status === 'completed'
    ) {
      void this.refresh(owner.novelId, owner.target as TargetLang);
    }
  }

  private async finishPipeline(pipeline: PipelineSnapshot): Promise<void> {
    if (pipeline.novelId !== null) {
      void this.novels.load();
    }
    if (pipeline.kind === ANALYSIS_KIND) {
      this.removePipeline(pipeline.id);
      this.lastFinished.set(pipeline);
      return;
    }
    if (pipeline.novelId !== null) {
      await this.refresh(pipeline.novelId, pipeline.target as TargetLang);
    }
    this.removePipeline(pipeline.id);
  }

  private removePipeline(pipelineId: number): void {
    this.activePipelines.set(withoutPipeline(this.running(), pipelineId));
  }

  private storeChapter(
    novelId: number,
    target: TargetLang,
    chapterId: string,
    wire: WireChapter,
  ): void {
    const current = this.of(novelId, target);
    this.storeTranslation(novelId, target, {
      ...current,
      chapters: { ...current.chapters, [chapterId]: fromWireChapter(wire) },
    });
  }

  private dropChapter(novelId: number, target: TargetLang, chapterId: string): void {
    const current = this.of(novelId, target);
    const chapters = { ...current.chapters };
    delete chapters[chapterId];
    this.storeTranslation(novelId, target, { ...current, chapters });
  }

  private storeTranslation(
    novelId: number,
    target: TargetLang,
    translation: NovelTranslation,
  ): void {
    this.store.set({ ...this.store(), [storeKey(novelId, target)]: translation });
  }
}
