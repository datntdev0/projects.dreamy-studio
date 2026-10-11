import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { PipelineStrip } from '../_components/strip.component';
import { PipelineCounts, PipelineKindStat } from '../pipeline.models';
import { countsOf, etaMs, formatDuration, kindIcon, kindStatsOf } from '../pipeline.rules';
import { outcomeOf } from '../pipeline.rules';
import { percentOf, PIPELINE_STATUS_DOTS, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { recentPipelines, successRate, timeLabel } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

const RECENT_LIMIT = 6;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-overview',
  host: { 'data-testid': 'pipeline-history-overview', class: 'contents' },
  imports: [Icon, CoreModule, PipelineStrip],
  templateUrl: './overview.component.html',
})
export class PipelineHistoryOverview {
  private readonly pipelines = inject(PipelineService);
  readonly counts = computed(this.buildCounts.bind(this));
  readonly rate = computed(this.buildRate.bind(this));
  readonly active = this.pipelines.running;
  readonly recent = computed(this.buildRecent.bind(this));
  readonly kinds = computed(this.buildKinds.bind(this));

  ownerOf(pipeline: PipelineSnapshot): string {
    return this.pipelines.ownerName(pipeline);
  }

  kindOf(pipeline: PipelineSnapshot): string {
    return this.pipelines.kindLabel(pipeline.kind);
  }

  iconOf(pipeline: PipelineSnapshot): string {
    return kindIcon(pipeline.kind);
  }

  percentOf(pipeline: PipelineSnapshot): number {
    return percentOf(pipeline);
  }

  dotOf(pipeline: PipelineSnapshot): string {
    return PIPELINE_STATUS_DOTS[outcomeOf(pipeline)];
  }

  statusKey(pipeline: PipelineSnapshot): LanguageKey {
    return PIPELINE_STATUS_KEYS[outcomeOf(pipeline)];
  }

  timeOf(pipeline: PipelineSnapshot): string {
    return timeLabel(pipeline, this.pipelines.now());
  }

  etaOf(pipeline: PipelineSnapshot): string {
    const eta = etaMs(pipeline, this.pipelines.now());
    return eta === null ? '' : formatDuration(eta);
  }

  select(pipeline: PipelineSnapshot): void {
    this.pipelines.select(pipeline.id);
  }

  private buildCounts(): PipelineCounts {
    return countsOf(this.pipelines.history());
  }

  private buildRate(): number {
    return successRate(this.counts());
  }

  private buildRecent(): PipelineSnapshot[] {
    return recentPipelines(this.pipelines.history(), RECENT_LIMIT);
  }

  private buildKinds(): PipelineKindStat[] {
    return kindStatsOf(this.pipelines.history());
  }
}
