import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { CoreModule } from '@shared/core.module';

import { PipelineCounts } from '../pipeline.models';
import { countsOf, PIPELINE_KINDS, PIPELINE_SIDE_LIMITS } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';
import { PipelineHistoryRun } from './run.component';
import { PipelineHistorySidebar } from './sidebar.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-panel',
  host: { 'data-testid': 'pipeline-history-panel', class: 'contents' },
  imports: [Icon, Resizer, CoreModule, PipelineHistoryRun, PipelineHistorySidebar],
  templateUrl: './container.panel.html',
})
export class PipelineHistoryPanel implements OnInit {
  readonly pipelines = inject(PipelineService);
  readonly sideLimits = PIPELINE_SIDE_LIMITS;
  readonly kinds = Object.values(PIPELINE_KINDS);
  readonly counts = computed(this.buildCounts.bind(this));

  ngOnInit(): void {
    void this.pipelines.load();
  }

  private buildCounts(): PipelineCounts {
    return countsOf(this.pipelines.history());
  }
}
