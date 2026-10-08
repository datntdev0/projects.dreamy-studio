import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { formatStamp, rangeText } from '@shared/utils/format';

import { PipelineTally, PipelineTaskGroup } from '../pipeline.models';
import { elapsedMs, etaMs, formatDuration, hasResultView, isActive } from '../pipeline.rules';
import { kindIcon, percentOf, runningTasks } from '../pipeline.rules';
import { chapterIdsOf, isGrouped, retryTasksOf, taskGroupsOf } from '../pipeline.rules';
import { tallyOf } from '../pipeline.rules';
import { PIPELINE_STATUS_BADGES, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';
import { PipelineHistorySteps } from './steps.component';

function isSaved(task: PipelineTask): boolean {
  return task.status === 'completed';
}

function isSavedGroup(group: PipelineTaskGroup): boolean {
  return group.done > 0;
}

function isActiveGroup(group: PipelineTaskGroup): boolean {
  return group.status === 'running';
}

function compareFinishedNewestFirst(left: PipelineTask, right: PipelineTask): number {
  return (right.finishedAt ?? '').localeCompare(left.finishedAt ?? '');
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-run',
  host: { 'data-testid': 'pipeline-history-run', class: 'contents' },
  imports: [Icon, CoreModule, PipelineHistorySteps],
  templateUrl: './run.component.html',
})
export class PipelineHistoryRun {
  readonly pipelines = inject(PipelineService);
  readonly pipeline = input.required<PipelineSnapshot>();
  readonly current = computed(this.buildCurrent.bind(this));
  readonly active = computed(this.buildActive.bind(this));
  readonly deliverables = computed(this.buildDeliverables.bind(this));
  readonly openable = computed(this.buildOpenable.bind(this));
  readonly rerunnable = computed(this.buildRerunnable.bind(this));
  readonly tally = computed(this.buildTally.bind(this));
  readonly grouped = computed(this.buildGrouped.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly savedGroups = computed(this.buildSavedGroups.bind(this));
  readonly currentGroup = computed(this.buildCurrentGroup.bind(this));
  readonly chapterCount = computed(this.buildChapterCount.bind(this));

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
    return PIPELINE_STATUS_KEYS[this.pipeline().status];
  }

  statusBadge(): string {
    return PIPELINE_STATUS_BADGES[this.pipeline().status];
  }

  range(): string {
    const pipeline = this.pipeline();
    const seqs: number[] = [];
    for (const chapterId of chapterIdsOf(pipeline)) {
      const seq = this.pipelines.chapterOf(pipeline, chapterId)?.seq;
      if (seq !== undefined) {
        seqs.push(seq);
      }
    }
    return seqs.length > 0 ? rangeText(seqs) : '—';
  }

  taskTag(task: PipelineTask): string {
    return this.pipelines.taskTag(this.pipeline(), task);
  }

  taskLabel(task: PipelineTask): string {
    return this.pipelines.taskLabel(this.pipeline(), task);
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

  savedCount(): number {
    return this.grouped() ? this.savedGroups().length : this.deliverables().length;
  }

  chapterTag(group: PipelineTaskGroup): string {
    return this.pipelines.chapterTagOf(this.pipeline(), group.chapterId);
  }

  chapterLabel(group: PipelineTaskGroup): string {
    return this.pipelines.chapterLabelOf(this.pipeline(), group.chapterId);
  }

  openChapter(group: PipelineTaskGroup): void {
    this.pipelines.openResult(this.pipeline(), group.chapterId);
  }

  open(task: PipelineTask): void {
    this.pipelines.openResult(this.pipeline(), task.chapterId);
  }

  rerunUnfinished(): void {
    void this.pipelines.rerun(this.pipeline(), this.rerunnable());
  }

  cancel(): void {
    void this.pipelines.cancel(this.pipeline().id);
  }

  private buildCurrent(): PipelineTask | null {
    return runningTasks(this.pipeline())[0] ?? null;
  }

  private buildActive(): boolean {
    return isActive(this.pipeline());
  }

  private buildDeliverables(): PipelineTask[] {
    return this.pipeline().tasks.filter(isSaved).sort(compareFinishedNewestFirst);
  }

  private buildRerunnable(): PipelineTask[] {
    const pipeline = this.pipeline();
    return retryTasksOf(pipeline, pipeline.tasks);
  }

  private buildTally(): PipelineTally {
    return tallyOf(this.pipeline());
  }

  private buildGrouped(): boolean {
    return isGrouped(this.pipeline().kind);
  }

  private buildGroups(): PipelineTaskGroup[] {
    return this.grouped() ? taskGroupsOf(this.pipeline()) : [];
  }

  private buildSavedGroups(): PipelineTaskGroup[] {
    return this.groups().filter(isSavedGroup);
  }

  private buildCurrentGroup(): PipelineTaskGroup | null {
    return this.groups().find(isActiveGroup) ?? null;
  }

  private buildChapterCount(): number {
    return chapterIdsOf(this.pipeline()).length;
  }

  private buildOpenable(): boolean {
    return hasResultView(this.pipeline());
  }
}
