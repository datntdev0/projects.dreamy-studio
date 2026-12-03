import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot, PipelineStatus } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { formatStamp } from '@shared/utils/format';

import { PipelineLogEntry } from '../pipeline.models';
import { durationMs, formatClock, formatDuration, isActive, kindIcon } from '../pipeline.rules';
import { kindKey, logOf, percentOf, PIPELINE_LOG_KEYS } from '../pipeline.rules';
import { PIPELINE_STATUS_BADGES, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';
import { PipelineStrip } from './strip.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-log',
  imports: [Icon, CoreModule, PipelineStrip],
  templateUrl: './log.component.html',
})
export class PipelineLog {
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
    return formatStamp(pipeline.startedAt ?? pipeline.createdAt);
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
    return formatDuration(durationMs(pipeline));
  }

  clockOf(entry: PipelineLogEntry): string {
    return formatClock(entry.time);
  }

  messageOf(pipeline: PipelineSnapshot, entry: PipelineLogEntry): string {
    const kind = kindKey(pipeline.kind);
    return this.languageService.translate(PIPELINE_LOG_KEYS[entry.kind], {
      id: pipeline.id,
      kind: kind ? this.languageService.translate(kind) : pipeline.kind,
      target: pipeline.target,
      total: pipeline.total,
      done: pipeline.done,
      failed: pipeline.failed,
      status: this.languageService.translate(PIPELINE_STATUS_KEYS[pipeline.status]),
      duration: formatDuration(durationMs(pipeline)),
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
