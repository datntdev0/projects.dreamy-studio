import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { Resizer } from '@components/resizer';
import { CoreModule } from '@shared/core.module';

import { WORKFLOW_SIDE_LIMITS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';
import { WorkflowBoardCompose } from './compose.component';
import { WorkflowBoardGallery } from './gallery.component';
import { WorkflowBoardRun } from './run.component';
import { WorkflowBoardRuns } from './runs.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-panel',
  host: { 'data-testid': 'workflow-board-panel', class: 'contents' },
  imports: [
    CoreModule,
    Resizer,
    WorkflowBoardCompose,
    WorkflowBoardGallery,
    WorkflowBoardRun,
    WorkflowBoardRuns,
  ],
  templateUrl: './container.panel.html',
})
export class WorkflowBoardPanel implements OnInit {
  readonly workflows = inject(WorkflowService);
  readonly sideLimits = WORKFLOW_SIDE_LIMITS;

  ngOnInit(): void {
    void this.workflows.init();
  }
}
