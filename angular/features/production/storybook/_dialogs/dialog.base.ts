import { computed, effect, inject, signal, untracked } from '@angular/core';
import { SegmentOption } from '@components/segments';
import { ProjectSummary } from '@services/models/project.models';
import { StorybookChapter } from '@services/models/storybook.models';
import { PipelineContextService } from '@services/pipeline-context.service';
import { StorybookContextService } from '@services/production-storybook-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { fieldValue } from '@shared/utils/dom';
import { rangeText } from '@shared/utils/format';

import { StorybookDialogsService } from '../storybook.dialogs.service';
import { StorybookRunRange, StorybookRunScope } from '../storybook.models';
import { busyChapterIds, chapterNo, clampChapterNo, presetRunRange } from '../storybook.run.rules';
import { STORYBOOK_RUN_ATTEMPTS, STORYBOOK_RUN_SCOPES } from '../storybook.run.rules';

export interface StorybookRunPlan {
  run: StorybookChapter[];
  missing: number[];
}

function toAttemptOption(value: number): SegmentOption {
  return { value: String(value), label: String(value) };
}

export abstract class StorybookRunDialogBase<
  D extends StorybookRunRange,
  P extends StorybookRunPlan,
> {
  protected readonly dialogs = inject(StorybookDialogsService);
  private readonly storybooks = inject(StorybookContextService);
  private readonly pipelines = inject(PipelineContextService);
  private readonly projects = inject(ProjectContextService);

  readonly scopes = STORYBOOK_RUN_SCOPES;
  readonly attemptOptions = STORYBOOK_RUN_ATTEMPTS.map(toAttemptOption);
  readonly draft = signal<D>(this.emptyDraft());
  readonly starting = signal(false);
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly open = computed(this.buildOpen.bind(this));
  readonly project = computed(this.buildProject.bind(this));
  readonly chapters = computed(this.buildChapters.bind(this));
  readonly plan = computed(this.buildPlan.bind(this));
  readonly firstNo = computed(this.buildFirstNo.bind(this));
  readonly lastNo = computed(this.buildLastNo.bind(this));
  readonly canStart = computed(this.buildCanStart.bind(this));

  protected constructor(private readonly kind: string) {
    effect(this.prepareOnOpen.bind(this));
  }

  protected abstract requestedProjectId(): number | null;

  protected abstract emptyDraft(): D;

  protected abstract planOf(chapters: StorybookChapter[], busy: string[], draft: D): P;

  protected abstract run(
    projectId: number,
    draft: D,
    chapters: StorybookChapter[],
  ): Promise<boolean>;

  abstract close(): void;

  rangeOf(numbers: number[]): string {
    return rangeText(numbers);
  }

  runNos(): number[] {
    return this.plan().run.map(chapterNo);
  }

  onScope(scope: StorybookRunScope): void {
    this.patch({ scope } as Partial<D>);
  }

  onFrom(event: Event): void {
    const input = event.target as HTMLInputElement;
    const fromNo = clampChapterNo(Number(fieldValue(event)), this.chapters());
    input.value = String(fromNo);
    const toNo = Math.max(this.draft().toNo, fromNo);
    this.patch({ scope: 'range', fromNo, toNo } as Partial<D>);
  }

  onTo(event: Event): void {
    const input = event.target as HTMLInputElement;
    const toNo = clampChapterNo(Number(fieldValue(event)), this.chapters());
    input.value = String(toNo);
    const fromNo = Math.min(this.draft().fromNo, toNo);
    this.patch({ scope: 'range', toNo, fromNo } as Partial<D>);
  }

  async start(): Promise<void> {
    const projectId = this.projectId();
    if (projectId === null || !this.canStart()) {
      return;
    }
    this.starting.set(true);
    const started = await this.run(projectId, this.draft(), this.plan().run);
    this.starting.set(false);
    if (started) {
      this.close();
    }
  }

  protected patch(change: Partial<D>): void {
    this.draft.set({ ...this.draft(), ...change });
  }

  private prepareOnOpen(): void {
    const projectId = this.projectId();
    if (projectId !== null) {
      untracked(this.prepare.bind(this, projectId));
    }
  }

  private async prepare(projectId: number): Promise<void> {
    this.draft.set(this.emptyDraft());
    this.starting.set(false);
    await Promise.all([this.projects.ensureLoaded(), this.storybooks.load(projectId)]);
    this.draft.set(presetRunRange(this.draft(), this.chapters(), this.plan().missing));
  }

  private buildProjectId(): number | null {
    return this.requestedProjectId();
  }

  private buildOpen(): boolean {
    return this.projectId() !== null;
  }

  private buildProject(): ProjectSummary | null {
    const id = this.projectId();
    return id === null ? null : (this.projects.projectById(id) ?? null);
  }

  private buildChapters(): StorybookChapter[] {
    const projectId = this.projectId();
    return projectId === null ? [] : (this.storybooks.bookOf(projectId)?.chapters ?? []);
  }

  private buildPlan(): P {
    const projectId = this.projectId();
    const busy =
      projectId === null ? [] : busyChapterIds(this.pipelines.running(), projectId, this.kind);
    return this.planOf(projectId === null ? [] : this.chapters(), busy, this.draft());
  }

  private buildFirstNo(): number {
    return this.chapters()[0]?.no ?? 1;
  }

  private buildLastNo(): number {
    const chapters = this.chapters();
    return chapters[chapters.length - 1]?.no ?? 1;
  }

  private buildCanStart(): boolean {
    return this.plan().run.length > 0 && !this.starting();
  }
}
