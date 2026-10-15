import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { CANVAS_KIND } from '@features/production/canvas/canvas.run';
import { CanvasService } from '@features/production/canvas/canvas.service';
import { LayoutService } from '@layout/layout.service';
import { TabsService } from '@layout/tabs.service';
import { displayName, NovelSummary, toNovelError } from '@services/models/novel.models';
import { PipelineOwner, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { PipelineEvent, PipelineLogLine, PipelineSubtask } from '@services/models/pipeline.models';
import { trackPipeline, withoutPipeline, withStarted } from '@services/models/pipeline.models';
import { toProjectError } from '@services/models/project.models';
import { ProjectSummary } from '@services/models/project.models';
import { clampLimit, DEFAULT_MAX_TASKS, MAX_TASKS_LIMIT } from '@services/models/settings.models';
import { NovelContextService } from '@services/novel-context.service';
import { PipelineContextService } from '@services/pipeline-context.service';
import { PipelineStoreService } from '@services/pipeline-store.service';
import { ExporterContextService } from '@services/postproduction-exporter-context.service';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { AudiobookContextService } from '@services/production-audiobook-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { SettingsStoreService } from '@services/settings-store.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { PipelineChapter, PipelineGroup, PipelineTally } from './pipeline.models';
import { chapterIdsOf, EXPORTER_KIND, kindIcon, kindKey } from './pipeline.rules';
import { groupPipelines, isActive, lastLineId, mergeLines } from './pipeline.rules';
import { PIPELINE_RESULT_MODULES } from './pipeline.rules';
import { PIPELINE_SIDE_LIMITS, rerunRequestOf } from './pipeline.rules';
import { stageKeyOf, stepNounKey, subtaskLabelOf, subtaskNounKey } from './pipeline.rules';

const CLOCK_MS = 1000;

@Injectable({ providedIn: 'root' })
export class PipelineService {
  private readonly context = inject(PipelineContextService);
  private readonly novels = inject(NovelContextService);
  private readonly translation = inject(NovelContextService).translation;
  private readonly canvas = inject(CanvasService);
  private readonly language = inject(LanguageService);
  private readonly projects = inject(ProjectContextService);
  private readonly scripting = inject(ScriptingContextService);
  private readonly audiobook = inject(AudiobookContextService);
  private readonly exporter = inject(ExporterContextService);
  private readonly layout = inject(LayoutService);
  private readonly tabs = inject(TabsService);
  private readonly store = inject(PipelineStoreService);
  private readonly settings = inject(SettingsStoreService);
  private readonly lines = signal<Record<number, PipelineLogLine[]>>({});
  private readonly fetching = new Set<number>();
  private readonly reruns = signal<PipelineSnapshot[]>([]);
  private readonly toasts = inject(ToastService);

  readonly loaded = this.context.loaded.asReadonly();
  readonly loading = this.context.loading.asReadonly();
  readonly clearing = this.context.clearing.asReadonly();
  readonly error = this.context.error.asReadonly();
  readonly selectedId = this.context.selectedId.asReadonly();
  readonly running = this.context.running;
  readonly totals = this.context.totals;
  readonly history = this.context.history;
  readonly selected = this.context.selected;
  readonly now = signal(Date.now());
  readonly sideWidth = signal(PIPELINE_SIDE_LIMITS.initial);
  readonly groups = computed(this.buildGroups.bind(this));
  readonly rerunning = signal(false);
  readonly maxTasks = signal(DEFAULT_MAX_TASKS);

  constructor() {
    effect(this.syncLines.bind(this));
    this.context.register(this.reruns.asReadonly());
    setInterval(this.tick.bind(this), CLOCK_MS);
  }

  linesOf(pipelineId: number): PipelineLogLine[] {
    return this.lines()[pipelineId] ?? [];
  }

  async loadLines(pipelineId: number): Promise<void> {
    if (this.fetching.has(pipelineId)) {
      return;
    }
    this.fetching.add(pipelineId);
    try {
      const current = this.linesOf(pipelineId);
      const next = await this.store.logList(pipelineId, lastLineId(current));
      if (next.length > 0) {
        this.lines.set({
          ...this.lines(),
          [pipelineId]: mergeLines(this.linesOf(pipelineId), next),
        });
      }
    } catch {
      return;
    } finally {
      this.fetching.delete(pipelineId);
    }
  }

  kindIcon(kind: string): string {
    return kindIcon(kind);
  }

  kindLabel(kind: string): string {
    const key = kindKey(kind);
    return key ? this.language.translate(key) : kind;
  }

  stepNoun(kind: string): string {
    return this.language.translate(stepNounKey(kind));
  }

  subtaskNoun(kind: string): string {
    const key = subtaskNounKey(kind);
    return key ? this.language.translate(key) : '';
  }

  subtaskLabel(kind: string, subtask: PipelineSubtask): string {
    const key = stageKeyOf(kind, subtask);
    return key ? this.language.translate(key) : subtaskLabelOf(subtask);
  }

  tallyText(tally: PipelineTally, noun: string): string {
    return this.language.translate('pipeline.count.of', {
      done: tally.done,
      total: tally.total,
      noun,
    });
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
    if (pipeline.kind === EXPORTER_KIND) {
      return undefined;
    }
    if (pipeline.projectId !== null) {
      return (
        this.unitOf(pipeline.projectId, chapterId) ??
        this.novelChapter(this.projects.projectById(pipeline.projectId)?.novelId ?? null, chapterId)
      );
    }
    return this.novelChapter(pipeline.novelId, chapterId);
  }

  taskTag(pipeline: PipelineSnapshot, task: PipelineTask): string {
    if (this.isUnitKind(pipeline.kind)) {
      return this.nodeTitle(pipeline, task);
    }
    const chapter = this.chapterOf(pipeline, task.chapterId);
    return chapter || !task.label ? this.chapterTag(chapter, task) : task.label;
  }

  taskLabel(pipeline: PipelineSnapshot, task: PipelineTask): string {
    if (this.isUnitKind(pipeline.kind)) {
      return this.nodeTitle(pipeline, task);
    }
    const chapter = this.chapterOf(pipeline, task.chapterId);
    if (task.label) {
      return chapter ? `${this.chapterTag(chapter, task)} · ${task.label}` : task.label;
    }
    const tag = this.chapterTag(chapter, task);
    return chapter?.title ? `${tag} · ${chapter.title}` : tag;
  }

  chapterTagOf(pipeline: PipelineSnapshot, chapterId: string): string {
    const chapter = this.chapterOf(pipeline, chapterId);
    return this.language.translate('pipeline.task.chapter', { seq: chapter?.seq ?? 0 });
  }

  chapterLabelOf(pipeline: PipelineSnapshot, chapterId: string): string {
    const tag = this.chapterTagOf(pipeline, chapterId);
    const title = this.chapterOf(pipeline, chapterId)?.title;
    return title ? `${tag} · ${title}` : tag;
  }

  async ensureLoaded(): Promise<void> {
    if (!this.loaded() && !this.loading()) {
      await this.load();
    }
  }

  async load(): Promise<void> {
    try {
      await Promise.all([this.novels.ensureLoaded(), this.projects.ensureLoaded()]);
    } catch (cause) {
      this.context.error.set(toNovelError(cause));
      return;
    }
    await this.context.load(this.buildOwners());
    this.loadRunningChapters(this.history());
    void this.loadLimits();
  }

  async clearHistory(): Promise<void> {
    await this.context.clearHistory();
    this.lines.set({});
  }

  select(id: number | null): void {
    this.context.select(id);
    const pipeline = this.selected();
    if (pipeline) {
      this.loadNames(pipeline);
    }
  }

  openLog(id: number): void {
    this.select(id);
    this.layout.showBottomTab('output');
  }

  openResult(pipeline: PipelineSnapshot, chapterId: string): void {
    const projectId = pipeline.projectId;
    const moduleId = PIPELINE_RESULT_MODULES[pipeline.kind];
    if (projectId === null || moduleId === undefined) {
      return;
    }
    if (pipeline.kind === EXPORTER_KIND) {
      void this.exporter.openRender(projectId, Number(chapterId), false);
      return;
    }
    this.tabs.openModule(projectId, this.projectName(projectId), moduleId);
    if (moduleId === 'scripting') {
      this.scripting.selectUnit(projectId, chapterId);
    }
    if (moduleId === 'audiobook') {
      this.audiobook.patchView(projectId, { unit: chapterId });
    }
  }

  revealResult(pipeline: PipelineSnapshot, chapterId: string): void {
    if (pipeline.projectId !== null && pipeline.kind === EXPORTER_KIND) {
      void this.exporter.openRender(pipeline.projectId, Number(chapterId), true);
    }
  }

  async rerun(pipeline: PipelineSnapshot, tasks: PipelineTask[]): Promise<void> {
    if (tasks.length === 0 || this.rerunning()) {
      return;
    }
    this.rerunning.set(true);
    try {
      const snapshot = await this.store.start(
        rerunRequestOf(pipeline, tasks),
        this.handleRerunEvent.bind(this),
      );
      this.reruns.set(withStarted(this.reruns(), snapshot));
      this.select(snapshot.id);
    } catch (cause) {
      const detail = toProjectError(cause).detail;
      this.toasts.show(this.language.translate('common.errorGeneric', { detail }), 'danger');
    } finally {
      this.rerunning.set(false);
    }
  }

  async cancel(id: number): Promise<void> {
    await this.translation.cancelPipeline(id);
  }

  private handleRerunEvent(event: PipelineEvent): void {
    if (event.type === 'finished') {
      this.reruns.set(withoutPipeline(this.reruns(), event.pipeline.id));
      const projectId = event.pipeline.projectId;
      if (projectId !== null) {
        void this.refreshAudio(event.pipeline, projectId);
        void this.projects.refreshModules(projectId);
      }
      return;
    }
    this.reruns.set(trackPipeline(this.reruns(), event));
  }

  private async refreshAudio(pipeline: PipelineSnapshot, projectId: number): Promise<void> {
    if (PIPELINE_RESULT_MODULES[pipeline.kind] !== 'audiobook') {
      return;
    }
    const refresh = this.audiobook.refreshUnit.bind(this.audiobook, projectId);
    await Promise.all(chapterIdsOf(pipeline).map(refresh)).catch(this.ignore);
  }

  private async loadLimits(): Promise<void> {
    try {
      const view = await this.settings.get();
      const limit = view.general.pipelines?.maxTasks;
      this.maxTasks.set(clampLimit(limit, MAX_TASKS_LIMIT, DEFAULT_MAX_TASKS));
    } catch {
      return;
    }
  }

  private buildGroups(): PipelineGroup[] {
    return groupPipelines(this.history(), this.now());
  }

  private tick(): void {
    this.now.set(Date.now());
    const pipeline = untracked(this.selected);
    if (pipeline && isActive(pipeline)) {
      void this.loadLines(pipeline.id);
    }
  }

  private syncLines(): void {
    const pipeline = this.selected();
    const status = pipeline?.status;
    if (pipeline && status) {
      untracked(this.loadLines.bind(this, pipeline.id));
    }
  }

  private buildOwners(): PipelineOwner[] {
    return [
      ...this.novels.novels().map(this.novelOwner),
      ...this.projects.projects().map(this.projectOwner),
    ];
  }

  private novelOwner(novel: NovelSummary): PipelineOwner {
    return { novelId: novel.id };
  }

  private projectOwner(project: ProjectSummary): PipelineOwner {
    return { projectId: project.id };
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

  private loadNames(pipeline: PipelineSnapshot): void {
    const projectId = pipeline.projectId;
    if (projectId !== null) {
      void this.scripting.ensureLoaded(projectId).catch(this.ignore);
    }
    const novelId =
      projectId === null
        ? pipeline.novelId
        : (this.projects.projectById(projectId)?.novelId ?? null);
    if (novelId !== null && this.novels.chaptersOf(novelId).length === 0) {
      void this.novels.loadChapters(novelId).catch(this.ignore);
    }
  }

  private novelChapter(novelId: number | null, chapterId: string): PipelineChapter | undefined {
    const rows = novelId === null ? [] : this.novels.chaptersOf(novelId);
    const chapter = rows.find((row) => row.id === chapterId);
    return chapter ? { seq: chapter.seq, title: chapter.title } : undefined;
  }

  private unitOf(projectId: number, unitId: string): PipelineChapter | undefined {
    const unit = this.scripting.scriptOf(projectId)?.units.find((item) => item.id === unitId);
    return unit ? { seq: unit.no, title: unit.title } : undefined;
  }

  private isUnitKind(kind: string): boolean {
    return kind === CANVAS_KIND;
  }

  private nodeTitle(pipeline: PipelineSnapshot, task: PipelineTask): string {
    const projectId = pipeline.projectId;
    const node = projectId === null ? undefined : this.canvas.node(projectId, task.chapterId);
    return node?.title ?? task.chapterId;
  }

  private chapterTag(chapter: PipelineChapter | undefined, task: PipelineTask): string {
    const key: LanguageKey = task.passage === null ? 'pipeline.task.chapter' : 'common.passageRef';
    return this.language.translate(key, { seq: chapter?.seq ?? 0, n: task.passage ?? 0 });
  }

  private ignore(): void {
    return;
  }
}
