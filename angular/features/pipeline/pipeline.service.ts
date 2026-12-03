import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { AudiobookService } from '@features/audiobook/audiobook.service';
import { CANVAS_KIND } from '@features/canvas/canvas.run';
import { CanvasService } from '@features/canvas/canvas.service';
import { CHARACTER_KIND } from '@features/character/character.run';
import { CharacterService } from '@features/character/character.service';
import { NovelError, NovelSummary } from '@features/novel/novel.models';
import { displayName, toNovelError } from '@features/novel/novel.rules';
import { NovelService } from '@features/novel/novel.service';
import { PipelineSnapshot, PipelineTask } from '@features/novel/novel.translation.models';
import { NovelTranslationService } from '@features/novel/novel.translation.service';
import { ProjectSummary } from '@features/project/project.models';
import { ProjectService } from '@features/project/project.service';
import { ScriptingService } from '@features/scripting/scripting.service';
import { LayoutService } from '@layout/layout.service';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { PipelineChapter, PipelineTotals } from './pipeline.models';
import { compareNewestFirst, HISTORY_LIMIT, totalsOf } from './pipeline.rules';

@Injectable({ providedIn: 'root' })
export class PipelineService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly novels = inject(NovelService);
  private readonly translation = inject(NovelTranslationService);
  private readonly audiobook = inject(AudiobookService);
  private readonly canvas = inject(CanvasService);
  private readonly characters = inject(CharacterService);
  private readonly language = inject(LanguageService);
  private readonly projects = inject(ProjectService);
  private readonly scripting = inject(ScriptingService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly layout = inject(LayoutService);
  private readonly records = signal<PipelineSnapshot[]>([]);
  private epoch = 0;
  private lastActiveCount = 0;
  private workspacePath: string | null | undefined = undefined;

  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly clearing = signal(false);
  readonly error = signal<NovelError | null>(null);
  readonly selectedId = signal<number | null>(null);
  readonly running = computed(this.buildRunning.bind(this));
  readonly totals = computed(this.buildTotals.bind(this));
  readonly history = computed(this.buildHistory.bind(this));
  readonly selected = computed(this.buildSelected.bind(this));

  constructor() {
    effect(this.syncWorkspace.bind(this));
    effect(this.syncActive.bind(this));
  }

  novelName(novelId: number): string {
    const novel = this.novels.novelById(novelId);
    return novel ? displayName(novel) : `#${novelId}`;
  }

  projectName(projectId: number): string {
    return this.projects.projectById(projectId)?.name ?? `#${projectId}`;
  }

  ownerName(pipeline: PipelineSnapshot): string {
    if (pipeline.projectId !== null) {
      return this.projectName(pipeline.projectId);
    }
    return pipeline.novelId === null ? '' : this.novelName(pipeline.novelId);
  }

  chapterOf(pipeline: PipelineSnapshot, chapterId: string): PipelineChapter | undefined {
    if (pipeline.projectId !== null) {
      return this.unitOf(pipeline.projectId, chapterId);
    }
    for (const chapter of pipeline.novelId === null
      ? []
      : this.novels.chaptersOf(pipeline.novelId)) {
      if (chapter.id === chapterId) {
        return { seq: chapter.seq, title: chapter.title };
      }
    }
    return undefined;
  }

  taskTag(pipeline: PipelineSnapshot, task: PipelineTask): string {
    return this.isUnitKind(pipeline.kind)
      ? this.unitTitle(pipeline, task)
      : this.chapterTag(this.chapterOf(pipeline, task.chapterId), task);
  }

  taskLabel(pipeline: PipelineSnapshot, task: PipelineTask): string {
    if (this.isUnitKind(pipeline.kind)) {
      return this.unitTitle(pipeline, task);
    }
    const chapter = this.chapterOf(pipeline, task.chapterId);
    const tag = this.chapterTag(chapter, task);
    return chapter?.title ? `${tag} · ${chapter.title}` : tag;
  }

  async ensureLoaded(): Promise<void> {
    if (!this.loaded() && !this.loading()) {
      await this.load();
    }
  }

  async load(): Promise<void> {
    const epoch = this.epoch;
    this.loading.set(true);
    this.error.set(null);
    try {
      await Promise.all([this.novels.ensureLoaded(), this.projects.ensureLoaded()]);
      const lists = await Promise.all([
        ...this.novels.novels().map(this.fetchNovel.bind(this)),
        ...this.projects.projects().map(this.fetchProject.bind(this)),
      ]);
      if (epoch === this.epoch) {
        const records = lists.flat().sort(compareNewestFirst);
        this.records.set(records);
        this.loaded.set(true);
        this.loadRunningChapters(records);
      }
    } catch (cause) {
      if (epoch === this.epoch) {
        this.error.set(toNovelError(cause));
      }
    } finally {
      if (epoch === this.epoch) {
        this.loading.set(false);
      }
    }
  }

  async clearHistory(): Promise<void> {
    this.clearing.set(true);
    this.error.set(null);
    try {
      await this.ipc.invoke<number>('pipeline_history_clear');
      this.selectedId.set(null);
      await this.load();
    } catch (cause) {
      this.error.set(toNovelError(cause));
    } finally {
      this.clearing.set(false);
    }
  }

  select(id: number | null): void {
    this.selectedId.set(id);
    const novelId = this.selected()?.novelId ?? null;
    if (novelId !== null && this.novels.chaptersOf(novelId).length === 0) {
      void this.novels.loadChapters(novelId).catch(this.ignore);
    }
  }

  openLog(id: number): void {
    this.select(id);
    this.layout.showBottomTab('output');
  }

  async cancel(id: number): Promise<void> {
    await this.translation.cancelPipeline(id);
  }

  reset(): void {
    this.epoch += 1;
    this.records.set([]);
    this.selectedId.set(null);
    this.loaded.set(false);
    this.loading.set(false);
    this.error.set(null);
    this.lastActiveCount = 0;
  }

  private loadRunningChapters(records: PipelineSnapshot[]): void {
    const novelIds = new Set<number>();
    for (const record of records) {
      const novelId = record.novelId;
      if (
        record.status === 'running' &&
        novelId !== null &&
        this.novels.chaptersOf(novelId).length === 0
      ) {
        novelIds.add(novelId);
      }
    }
    for (const novelId of novelIds) {
      void this.novels.loadChapters(novelId).catch(this.ignore);
    }
  }

  private unitOf(projectId: number, unitId: string): PipelineChapter | undefined {
    const unit = this.scripting.scriptOf(projectId)?.units.find((item) => item.id === unitId);
    return unit ? { seq: unit.no, title: unit.title } : undefined;
  }

  private isUnitKind(kind: string): boolean {
    return kind === CANVAS_KIND || kind === CHARACTER_KIND;
  }

  private unitTitle(pipeline: PipelineSnapshot, task: PipelineTask): string {
    const projectId = pipeline.projectId;
    if (projectId !== null && pipeline.kind === CHARACTER_KIND) {
      return this.characters.taskLabel(projectId, task.chapterId);
    }
    return this.nodeTitle(pipeline, task);
  }

  private nodeTitle(pipeline: PipelineSnapshot, task: PipelineTask): string {
    const projectId = pipeline.projectId;
    const node = projectId === null ? undefined : this.canvas.node(projectId, task.chapterId);
    return node?.title ?? task.chapterId;
  }

  private chapterTag(chapter: PipelineChapter | undefined, task: PipelineTask): string {
    const key: LanguageKey =
      task.passage === null ? 'pipeline.task.chapter' : 'pipeline.task.passage';
    return this.language.translate(key, { seq: chapter?.seq ?? 0, n: task.passage ?? 0 });
  }

  private ignore(): void {
    return;
  }

  private fetchNovel(novel: NovelSummary): Promise<PipelineSnapshot[]> {
    return this.ipc.invoke<PipelineSnapshot[]>('pipeline_history_list', {
      novelId: novel.id,
      limit: HISTORY_LIMIT,
    });
  }

  private fetchProject(project: ProjectSummary): Promise<PipelineSnapshot[]> {
    return this.ipc.invoke<PipelineSnapshot[]>('pipeline_history_list', {
      projectId: project.id,
      limit: HISTORY_LIMIT,
    });
  }

  private buildRunning(): PipelineSnapshot[] {
    return [
      ...this.translation.running(),
      ...this.audiobook.running(),
      ...this.canvas.running(),
      ...this.characters.activePipelines(),
    ];
  }

  private buildTotals(): PipelineTotals {
    return totalsOf(this.running());
  }

  private buildHistory(): PipelineSnapshot[] {
    const active = this.running();
    const out: PipelineSnapshot[] = [];
    for (const record of this.records()) {
      out.push(active.find((pipeline) => pipeline.id === record.id) ?? record);
    }
    for (const pipeline of active) {
      if (!out.some(this.isSamePipeline.bind(this, pipeline))) {
        out.unshift(pipeline);
      }
    }
    return out;
  }

  private buildSelected(): PipelineSnapshot | null {
    const id = this.selectedId();
    for (const pipeline of this.history()) {
      if (pipeline.id === id) {
        return pipeline;
      }
    }
    return null;
  }

  private isSamePipeline(target: PipelineSnapshot, candidate: PipelineSnapshot): boolean {
    return target.id === candidate.id;
  }

  private syncActive(): void {
    const count = this.running().length;
    untracked(this.applyActive.bind(this, count));
  }

  private applyActive(count: number): void {
    const finished = count < this.lastActiveCount;
    this.lastActiveCount = count;
    if (finished && this.loaded()) {
      void this.load();
    }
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
