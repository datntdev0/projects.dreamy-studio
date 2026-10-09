import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { Resizer } from '@components/resizer';
import { CoreModule } from '@shared/core.module';

import { PIPELINE_SIDE_LIMITS } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';
import { PipelineHistoryOverview } from './overview.component';
import { PipelineHistoryRun } from './run.component';
import { PipelineHistorySidebar } from './sidebar.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-panel',
  host: { 'data-testid': 'pipeline-history-panel', class: 'contents' },
  imports: [
    Resizer,
    CoreModule,
    PipelineHistoryOverview,
    PipelineHistoryRun,
    PipelineHistorySidebar,
  ],
  templateUrl: './container.panel.html',
})
export class PipelineHistoryPanel implements OnInit {
  readonly pipelines = inject(PipelineService);
  readonly sideLimits = PIPELINE_SIDE_LIMITS;

  ngOnInit(): void {
    void this.pipelines.load();
  }
}
