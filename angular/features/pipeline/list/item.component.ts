import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot, PipelineStatus, PipelineTask } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { PipelineStrip } from '../_components/strip.component';
import { durationLabel, elapsedMs, etaMs, firstError, formatDuration } from '../pipeline.rules';
import { isActive, kindIcon, kindKey, percentOf, phaseKeyOf } from '../pipeline.rules';
import { PIPELINE_STATUS_BADGES } from '../pipeline.rules';
import { PIPELINE_STATUS_KEYS, queuedCount, runningTasks, startedStamp } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'li[app-pipeline-list-item]',
  host: {
    class: 'pipe-item',
    'data-testid': 'pipeline-list-item',
    '[class.is-running]': 'running()',
    '[class.is-selected]': 'selected()',
    '[attr.data-pipeline-id]': 'pipeline().id',
    '[attr.data-status]': 'pipeline().status',
    '[attr.data-kind]': 'pipeline().kind',
  },
  imports: [Icon, CoreModule, PipelineStrip],
  templateUrl: './item.component.html',
})
export class PipelineListItem {
  readonly pipelines = inject(PipelineService);

  readonly pipeline = input.required<PipelineSnapshot>();
  readonly selected = input(false);
  readonly now = input(0);
  readonly running = computed(this.isRunning.bind(this));
  readonly percent = computed(this.buildPercent.bind(this));
  readonly active = computed(this.buildActive.bind(this));
  readonly queued = computed(this.buildQueued.bind(this));
  readonly error = computed(this.buildError.bind(this));
  readonly elapsed = computed(this.buildElapsed.bind(this));
  readonly eta = computed(this.buildEta.bind(this));
  readonly duration = computed(this.buildDuration.bind(this));
  readonly stamp = computed(this.buildStamp.bind(this));
  readonly novel = computed(this.buildNovel.bind(this));
  readonly icon = computed(this.buildIcon.bind(this));
  readonly kind = computed(this.buildKind.bind(this));
  readonly badge = computed(this.buildBadge.bind(this));
  readonly statusKey = computed(this.buildStatusKey.bind(this));
  readonly noun = computed(this.buildNoun.bind(this));

  taskTag(task: PipelineTask): string {
    return this.pipelines.taskTag(this.pipeline(), task);
  }

  phaseKey(task: PipelineTask): LanguageKey | null {
    return phaseKeyOf(task);
  }

  open(): void {
    this.pipelines.openLog(this.pipeline().id);
  }

  cancel(): void {
    void this.pipelines.cancel(this.pipeline().id);
  }

  private isRunning(): boolean {
    return isActive(this.pipeline());
  }

  private buildPercent(): number {
    return percentOf(this.pipeline());
  }

  private buildActive(): PipelineTask[] {
    return runningTasks(this.pipeline());
  }

  private buildQueued(): number {
    return queuedCount(this.pipeline());
  }

  private buildError(): string {
    return firstError(this.pipeline());
  }

  private buildElapsed(): string {
    return formatDuration(elapsedMs(this.pipeline(), this.now()));
  }

  private buildEta(): string {
    const eta = etaMs(this.pipeline(), this.now());
    return eta === null ? '' : formatDuration(eta);
  }

  private buildDuration(): string {
    return durationLabel(this.pipeline());
  }

  private buildStamp(): string {
    return startedStamp(this.pipeline());
  }

  private buildNovel(): string {
    return this.pipelines.ownerName(this.pipeline());
  }

  private buildIcon(): string {
    return kindIcon(this.pipeline().kind);
  }

  private buildKind(): LanguageKey | null {
    return kindKey(this.pipeline().kind);
  }

  private buildNoun(): string {
    return this.pipelines.stepNoun(this.pipeline().kind);
  }

  private buildBadge(): string {
    return PIPELINE_STATUS_BADGES[this.pipeline().status];
  }

  private buildStatusKey(): LanguageKey {
    const status: PipelineStatus = this.pipeline().status;
    return PIPELINE_STATUS_KEYS[status];
  }
}
