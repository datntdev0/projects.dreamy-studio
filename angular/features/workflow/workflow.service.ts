import { computed, inject, Injectable, signal } from '@angular/core';
import { ChapterRow, displayName } from '@services/models/novel.models';
import { ProjectSummary } from '@services/models/project.models';
import { WorkflowControl, WorkflowDecision, WorkflowRun } from '@services/models/workflow.models';
import { WorkflowControlTarget, WorkflowStepId } from '@services/models/workflow.models';
import { NovelContextService } from '@services/novel-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { WorkflowContextService } from '@services/workflow-context.service';

import { WorkflowDraft, WorkflowEstimate, WorkflowPlan, WorkflowRunGroup } from './workflow.models';
import { WorkflowView } from './workflow.models';
import { WorkflowNavigation } from './workflow.navigation';
import { busyChapterIds, clampSeq, coveredChapterIds, draftGates } from './workflow.rules';
import { draftSteps } from './workflow.rules';
import { emptyDraft, estimateOf, groupRuns, isWorkflowProject } from './workflow.rules';
import { planChapters, taskChapterId, taskOf } from './workflow.rules';
import { WORKFLOW_SIDE_LIMITS } from './workflow.rules';

@Injectable({ providedIn: 'root' })
export class WorkflowService {
  private readonly context = inject(WorkflowContextService);
  private readonly projectContext = inject(ProjectContextService);
  private readonly novels = inject(NovelContextService);
  private readonly navigation = inject(WorkflowNavigation);

  readonly loaded = this.context.loaded.asReadonly();
  readonly loading = this.context.loading.asReadonly();
  readonly busy = this.context.busy.asReadonly();
  readonly error = this.context.error.asReadonly();
  readonly runs = this.context.runs;
  readonly view = signal<WorkflowView>('gallery');
  readonly sideWidth = signal(WORKFLOW_SIDE_LIMITS.initial);
  readonly selectedId = signal<number | null>(null);
  readonly selected = computed(this.buildSelected.bind(this));
  readonly expandedSteps = signal<WorkflowStepId[]>([]);
  readonly groups = computed(this.buildGroups.bind(this));
  readonly draft = signal<WorkflowDraft>(emptyDraft(null));
  readonly projects = computed(this.buildProjects.bind(this));
  readonly draftProject = computed(this.buildDraftProject.bind(this));
  readonly draftNovelName = computed(this.buildDraftNovelName.bind(this));
  readonly draftChapters = computed(this.buildDraftChapters.bind(this));
  readonly plan = computed(this.buildPlan.bind(this));
  readonly estimate = computed(this.buildEstimate.bind(this));

  async init(): Promise<void> {
    await Promise.all([
      this.context.ensureLoaded(),
      this.projectContext.ensureLoaded(),
      this.novels.ensureLoaded(),
    ]);
  }

  refresh(): void {
    void this.context.load();
  }

  openGallery(): void {
    this.selectedId.set(null);
    this.view.set('gallery');
  }

  async compose(projectId: number | null = null): Promise<void> {
    this.selectedId.set(null);
    this.view.set('compose');
    const target = projectId ?? this.projects()[0]?.id ?? null;
    this.draft.set(emptyDraft(target));
    await this.loadDraftChapters();
  }

  selectRun(id: number): void {
    this.expandedSteps.set([]);
    this.selectedId.set(id);
    this.view.set('run');
  }

  async setProject(projectId: number): Promise<void> {
    this.draft.set({ ...this.draft(), projectId });
    await this.loadDraftChapters();
  }

  updateDraft(patch: Partial<WorkflowDraft>): void {
    this.draft.set({ ...this.draft(), ...patch });
  }

  setFrom(value: number): number {
    const fromSeq = clampSeq(value, this.draftChapters());
    const toSeq = Math.max(this.draft().toSeq, fromSeq);
    this.updateDraft({ scope: 'range', fromSeq, toSeq });
    return fromSeq;
  }

  setTo(value: number): number {
    const toSeq = clampSeq(value, this.draftChapters());
    const fromSeq = Math.min(this.draft().fromSeq, toSeq);
    this.updateDraft({ scope: 'range', fromSeq, toSeq });
    return toSeq;
  }

  async start(): Promise<void> {
    const draft = this.draft();
    const chapters = this.plan().run;
    if (draft.projectId === null || chapters.length === 0) {
      return;
    }
    const run = await this.context.start({
      projectId: draft.projectId,
      template: 'audiobook',
      mode: draft.mode,
      overwrite: draft.scope !== 'missing' && draft.overwrite,
      maxAttempts: draft.maxAttempts,
      chapterIds: chapters.map(chapterIdOf),
      beatSeconds: draft.beatSeconds,
      narration: draft.narration,
      heading: draft.heading,
      pause: draft.pause,
      steps: draftSteps(draft),
      gates: draftGates(draft),
    });
    if (run) {
      this.selectRun(run.id);
    }
  }

  async control(action: WorkflowControl, target: WorkflowControlTarget = {}): Promise<void> {
    const run = this.selected();
    if (run) {
      await this.context.control(run.id, action, target);
    }
  }

  async clearHistory(): Promise<void> {
    await this.context.clearHistory();
    if (this.view() === 'run' && !this.selected()) {
      this.openGallery();
    }
  }

  toggleStep(step: WorkflowStepId): void {
    const open = this.expandedSteps();
    this.expandedSteps.set(
      open.includes(step) ? open.filter(isOtherStep.bind(null, step)) : [...open, step],
    );
  }

  async resolve(reviewId: number, decision: WorkflowDecision): Promise<void> {
    const run = this.selected();
    if (run) {
      await this.context.resolve(run.id, reviewId, decision);
    }
  }

  projectName(projectId: number): string {
    return this.projectContext.projectById(projectId)?.name ?? `#${projectId}`;
  }

  openTask(run: WorkflowRun, step: WorkflowStepId, taskId: string): void {
    const task = taskOf(run, step, taskId);
    const chapterId = task ? taskChapterId(task) : null;
    if (chapterId !== null) {
      const name = this.projectName(run.projectId);
      void this.navigation.openStep(run.projectId, name, step, chapterId);
    }
  }

  private async loadDraftChapters(): Promise<void> {
    const novelId = this.draftProject()?.novelId ?? null;
    if (novelId === null) {
      return;
    }
    const rows = await this.novels.loadChapters(novelId);
    const missing = this.plan().missing;
    this.updateDraft({
      scope: missing.length > 0 ? 'missing' : 'range',
      fromSeq: missing[0] ?? rows[0]?.seq ?? 1,
      toSeq: missing[missing.length - 1] ?? rows[rows.length - 1]?.seq ?? 1,
    });
  }

  private buildSelected(): WorkflowRun | null {
    return this.context.runById(this.selectedId());
  }

  private buildGroups(): WorkflowRunGroup[] {
    return groupRuns(this.runs());
  }

  private buildProjects(): ProjectSummary[] {
    return this.projectContext.projects().filter(isWorkflowProject);
  }

  private buildDraftProject(): ProjectSummary | null {
    const id = this.draft().projectId;
    return id === null ? null : (this.projectContext.projectById(id) ?? null);
  }

  private buildDraftNovelName(): string {
    const novelId = this.draftProject()?.novelId ?? null;
    const novel = novelId === null ? undefined : this.novels.novelById(novelId);
    return novel ? displayName(novel) : '';
  }

  private buildDraftChapters(): ChapterRow[] {
    const novelId = this.draftProject()?.novelId ?? null;
    return novelId === null ? [] : this.novels.chaptersOf(novelId);
  }

  private buildPlan(): WorkflowPlan {
    const draft = this.draft();
    const runs = this.runs();
    const covered = coveredChapterIds(runs, draft.projectId, draftSteps(draft));
    const busy = busyChapterIds(runs, draft.projectId);
    return planChapters(this.draftChapters(), covered, busy, draft);
  }

  private buildEstimate(): WorkflowEstimate {
    return estimateOf(this.plan().run, this.draft());
  }
}

function isOtherStep(step: WorkflowStepId, candidate: WorkflowStepId): boolean {
  return candidate !== step;
}

function chapterIdOf(row: ChapterRow): string {
  return row.id;
}
