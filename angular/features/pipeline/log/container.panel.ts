import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot, PipelineStatus } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { formatClock } from '@shared/utils/format';

import { PipelineStrip } from '../_components/strip.component';
import { PipelineLogEntry } from '../pipeline.models';
import { durationLabel, isActive, kindIcon, kindKey, logOf, percentOf } from '../pipeline.rules';
import { PIPELINE_LOG_KEYS, PIPELINE_STATUS_BADGES, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { startedStamp } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-log-panel',
  host: { 'data-testid': 'pipeline-log-panel', class: 'contents' },
  imports: [Icon, CoreModule, PipelineStrip],
  templateUrl: './container.panel.html',
})
export class PipelineLogPanel {
  private readonly languageService = inject(LanguageService);

  readonly pipelines = inject(PipelineService);
  readonly entries = computed(this.buildEntries.bind(this));

  novelOf(pipeline: PipelineSnapshot): string {
    return this.pipelines.ownerName(pipeline);
  }

  iconOf(pipeline: PipelineSnapshot): string {
    return kindIcon(pipeline.kind);
  }

  stampOf(pipeline: PipelineSnapshot): string {
    return startedStamp(pipeline);
  }

  kindOf(pipeline: PipelineSnapshot): LanguageKey | null {
    return kindKey(pipeline.kind);
  }

  statusKey(status: PipelineStatus): LanguageKey {
    return PIPELINE_STATUS_KEYS[status];
  }

  statusBadge(status: PipelineStatus): string {
    return PIPELINE_STATUS_BADGES[status];
  }

  percent(pipeline: PipelineSnapshot): number {
    return percentOf(pipeline);
  }

  durationOf(pipeline: PipelineSnapshot): string {
    return durationLabel(pipeline);
  }

  clockOf(entry: PipelineLogEntry): string {
    return formatClock(entry.time);
  }

  messageOf(pipeline: PipelineSnapshot, entry: PipelineLogEntry): string {
    return this.languageService.translate(PIPELINE_LOG_KEYS[entry.kind], {
      id: pipeline.id,
      kind: this.pipelines.kindLabel(pipeline.kind),
      target: pipeline.target,
      total: pipeline.total,
      done: pipeline.done,
      failed: pipeline.failed,
      status: this.languageService.translate(PIPELINE_STATUS_KEYS[pipeline.status]),
      duration: durationLabel(pipeline),
      label: entry.task ? this.pipelines.taskLabel(pipeline, entry.task) : '',
      progress: entry.task?.progress ?? 0,
      error: entry.task?.error ?? '',
    });
  }

  isActive(pipeline: PipelineSnapshot): boolean {
    return isActive(pipeline);
  }

  cancel(): void {
    const pipeline = this.pipelines.selected();
    if (pipeline) {
      void this.pipelines.cancel(pipeline.id);
    }
  }

  private buildEntries(): PipelineLogEntry[] {
    const pipeline = this.pipelines.selected();
    return pipeline ? logOf(pipeline) : [];
  }
}
