import { inject, Injectable } from '@angular/core';
import { CANVAS_KIND } from '@features/canvas/canvas.run';
import { CanvasService } from '@features/canvas/canvas.service';
import { CHARACTER_KIND } from '@features/character/character.run';
import { CharacterService } from '@features/character/character.service';
import { LayoutService } from '@layout/layout.service';
import { displayName, NovelSummary, toNovelError } from '@services/models/novel.models';
import { PipelineOwner, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { ProjectSummary } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { PipelineContextService } from '@services/pipeline-context.service';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { PipelineChapter } from './pipeline.models';
import { kindIcon, kindKey } from './pipeline.rules';

@Injectable({ providedIn: 'root' })
export class PipelineService {
  private readonly context = inject(PipelineContextService);
  private readonly novels = inject(NovelContextService);
  private readonly translation = inject(NovelContextService).translation;
  private readonly canvas = inject(CanvasService);
  private readonly characters = inject(CharacterService);
  private readonly language = inject(LanguageService);
  private readonly projects = inject(ProjectContextService);
  private readonly scripting = inject(ScriptingContextService);
  private readonly layout = inject(LayoutService);

  readonly loaded = this.context.loaded.asReadonly();
  readonly loading = this.context.loading.asReadonly();
  readonly clearing = this.context.clearing.asReadonly();
  readonly error = this.context.error.asReadonly();
  readonly selectedId = this.context.selectedId.asReadonly();
  readonly running = this.context.running;
  readonly totals = this.context.totals;
  readonly history = this.context.history;
  readonly selected = this.context.selected;

  kindIcon(kind: string): string {
    return kindIcon(kind);
  }

  kindLabel(kind: string): string {
    const key = kindKey(kind);
    return key ? this.language.translate(key) : kind;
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
    try {
      await Promise.all([this.novels.ensureLoaded(), this.projects.ensureLoaded()]);
    } catch (cause) {
      this.context.error.set(toNovelError(cause));
      return;
    }
    await this.context.load(this.buildOwners());
    this.loadRunningChapters(this.history());
  }

  clearHistory(): Promise<void> {
    return this.context.clearHistory();
  }

  select(id: number | null): void {
    this.context.select(id);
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
    const key: LanguageKey = task.passage === null ? 'pipeline.task.chapter' : 'common.passageRef';
    return this.language.translate(key, { seq: chapter?.seq ?? 0, n: task.passage ?? 0 });
  }

  private ignore(): void {
    return;
  }
}
