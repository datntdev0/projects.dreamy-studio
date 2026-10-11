import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { PipelineConsole } from '../_components/console.component';
import { PipelineStrip } from '../_components/strip.component';
import { durationLabel, isActive, kindIcon, kindKey, percentOf } from '../pipeline.rules';
import { outcomeOf } from '../pipeline.rules';
import { PIPELINE_STATUS_BADGES, PIPELINE_STATUS_KEYS, startedStamp } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-log-panel',
  host: { 'data-testid': 'pipeline-log-panel', class: 'contents' },
  imports: [Icon, CoreModule, PipelineConsole, PipelineStrip],
  templateUrl: './container.panel.html',
})
export class PipelineLogPanel {
  readonly pipelines = inject(PipelineService);

  novelOf(pipeline: PipelineSnapshot): string {
    return this.pipelines.ownerName(pipeline);
  }

  iconOf(pipeline: PipelineSnapshot): string {
    return kindIcon(pipeline.kind);
  }

  stampOf(pipeline: PipelineSnapshot): string {
    return startedStamp(pipeline);
  }

  nounOf(pipeline: PipelineSnapshot): string {
    return this.pipelines.stepNoun(pipeline.kind);
  }

  kindOf(pipeline: PipelineSnapshot): LanguageKey | null {
    return kindKey(pipeline.kind);
  }

  statusKey(pipeline: PipelineSnapshot): LanguageKey {
    return PIPELINE_STATUS_KEYS[outcomeOf(pipeline)];
  }

  statusBadge(pipeline: PipelineSnapshot): string {
    return PIPELINE_STATUS_BADGES[outcomeOf(pipeline)];
  }

  percent(pipeline: PipelineSnapshot): number {
    return percentOf(pipeline);
  }

  durationOf(pipeline: PipelineSnapshot): string {
    return durationLabel(pipeline);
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
}
