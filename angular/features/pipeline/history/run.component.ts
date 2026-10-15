import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { formatStamp, rangeText } from '@shared/utils/format';

import { PipelineOutcome, PipelineTally } from '../pipeline.models';
import { chapterIdsOf, compareFinishedNewestFirst, elapsedMs, etaMs } from '../pipeline.rules';
import { formatDuration, hasResultView, isActive, isCompleted, kindIcon } from '../pipeline.rules';
import { EXPORTER_KIND, outcomeOf } from '../pipeline.rules';
import { percentOf, phaseKeyOf, retryTasksOf, runningTasks } from '../pipeline.rules';
import { stepSubtaskTally } from '../pipeline.rules';
import { subtaskTallyOf, tallyOf } from '../pipeline.rules';
import { PIPELINE_STATUS_BADGES, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';
import { PipelineHistorySteps } from './steps.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-run',
  host: { 'data-testid': 'pipeline-history-run', class: 'contents' },
  imports: [Icon, CoreModule, PipelineHistorySteps],
  templateUrl: './run.component.html',
})
export class PipelineHistoryRun {
  private readonly languageService = inject(LanguageService);

  readonly pipelines = inject(PipelineService);
  readonly pipeline = input.required<PipelineSnapshot>();
  readonly outcome = computed(this.buildOutcome.bind(this));
  readonly running = computed(this.buildRunning.bind(this));
  readonly current = computed(this.buildCurrent.bind(this));
  readonly active = computed(this.buildActive.bind(this));
  readonly deliverables = computed(this.buildDeliverables.bind(this));
  readonly openable = computed(this.buildOpenable.bind(this));
  readonly revealable = computed(this.buildRevealable.bind(this));
  readonly rerunnable = computed(this.buildRerunnable.bind(this));
  readonly tally = computed(this.buildTally.bind(this));
  readonly subtaskTally = computed(this.buildSubtaskTally.bind(this));
  readonly stepNoun = computed(this.buildStepNoun.bind(this));
  readonly subtaskNoun = computed(this.buildSubtaskNoun.bind(this));
  readonly scope = computed(this.buildScope.bind(this));

  title(): string {
    return `${this.pipelines.kindLabel(this.pipeline().kind)} · ${this.pipelines.ownerName(this.pipeline())}`;
  }

  icon(): string {
    return kindIcon(this.pipeline().kind);
  }

  percent(): number {
    return percentOf(this.pipeline());
  }

  statusKey(): LanguageKey {
    return PIPELINE_STATUS_KEYS[this.outcome()];
  }

  statusBadge(): string {
    return PIPELINE_STATUS_BADGES[this.outcome()];
  }

  taskTag(task: PipelineTask): string {
    return this.pipelines.taskTag(this.pipeline(), task);
  }

  taskLabel(task: PipelineTask): string {
    return this.pipelines.taskLabel(this.pipeline(), task);
  }

  subtaskText(task: PipelineTask): string {
    return task.subtasks.length > 0
      ? this.pipelines.tallyText(stepSubtaskTally(task), this.subtaskNoun())
      : '';
  }

  phaseKey(task: PipelineTask): LanguageKey | null {
    return phaseKeyOf(task);
  }

  runningSubtasks(task: PipelineTask): number {
    return stepSubtaskTally(task).running;
  }

  tallyText(tally: PipelineTally, noun: string): string {
    return this.pipelines.tallyText(tally, noun);
  }

  elapsed(): string {
    return formatDuration(elapsedMs(this.pipeline(), this.pipelines.now()));
  }

  eta(): string {
    const eta = etaMs(this.pipeline(), this.pipelines.now());
    return eta === null ? '' : formatDuration(eta);
  }

  stamp(iso: string | null): string {
    return iso ? formatStamp(iso) : '';
  }

  lastSaved(): string {
    return this.stamp(this.deliverables()[0]?.finishedAt ?? null);
  }

  open(task: PipelineTask): void {
    this.pipelines.openResult(this.pipeline(), task.chapterId);
  }

  reveal(task: PipelineTask): void {
    this.pipelines.revealResult(this.pipeline(), task.chapterId);
  }

  rerunUnfinished(): void {
    void this.pipelines.rerun(this.pipeline(), this.rerunnable());
  }

  cancel(): void {
    void this.pipelines.cancel(this.pipeline().id);
  }

  private buildOutcome(): PipelineOutcome {
    return outcomeOf(this.pipeline());
  }

  private buildRunning(): PipelineTask[] {
    return runningTasks(this.pipeline());
  }

  private buildCurrent(): PipelineTask | null {
    return this.running()[0] ?? null;
  }

  private buildActive(): boolean {
    return isActive(this.pipeline());
  }

  private buildDeliverables(): PipelineTask[] {
    return this.pipeline().tasks.filter(isCompleted).sort(compareFinishedNewestFirst);
  }

  private buildRerunnable(): PipelineTask[] {
    const pipeline = this.pipeline();
    return retryTasksOf(pipeline, pipeline.tasks);
  }

  private buildTally(): PipelineTally {
    return tallyOf(this.pipeline());
  }

  private buildSubtaskTally(): PipelineTally | null {
    return subtaskTallyOf(this.pipeline());
  }

  private buildStepNoun(): string {
    return this.pipelines.stepNoun(this.pipeline().kind);
  }

  private buildSubtaskNoun(): string {
    return this.pipelines.subtaskNoun(this.pipeline().kind);
  }

  private buildScope(): string {
    const pipeline = this.pipeline();
    const seqs: number[] = [];
    for (const chapterId of chapterIdsOf(pipeline)) {
      const seq = this.pipelines.chapterOf(pipeline, chapterId)?.seq;
      if (seq !== undefined) {
        seqs.push(seq);
      }
    }
    if (seqs.length > 0) {
      return this.languageService.translate('pipeline.run.range', { range: rangeText(seqs) });
    }
    return pipeline.target || '—';
  }

  private buildOpenable(): boolean {
    return hasResultView(this.pipeline());
  }

  private buildRevealable(): boolean {
    return this.openable() && this.pipeline().kind === EXPORTER_KIND;
  }
}
