import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { WorkflowControl, WorkflowDecision, WorkflowRun } from './models/workflow.models';
import { WorkflowControlTarget, WorkflowStartRequest } from './models/workflow.models';
import { WorkflowEvent } from './models/workflow.models';

@Injectable({ providedIn: 'root' })
export class WorkflowStoreService {
  private readonly ipc = inject(DesktopIpcService);

  list(): Promise<WorkflowRun[]> {
    return this.ipc.invoke<WorkflowRun[]>('workflow_run_list');
  }

  historyClear(): Promise<number> {
    return this.ipc.invoke<number>('workflow_history_clear');
  }

  subscribe(onEvent: (event: WorkflowEvent) => void): Promise<void> {
    return this.ipc.invoke<void>('workflow_run_subscribe', {
      onEvent: this.ipc.channel<WorkflowEvent>(onEvent),
    });
  }

  start(request: WorkflowStartRequest): Promise<WorkflowRun> {
    return this.ipc.invoke<WorkflowRun>('workflow_run_start', { ...request });
  }

  control(
    runId: number,
    action: WorkflowControl,
    target: WorkflowControlTarget = {},
  ): Promise<WorkflowRun> {
    return this.ipc.invoke<WorkflowRun>('workflow_run_control', { runId, action, ...target });
  }

  resolve(runId: number, reviewId: number, decision: WorkflowDecision): Promise<WorkflowRun> {
    return this.ipc.invoke<WorkflowRun>('workflow_review_resolve', { runId, reviewId, decision });
  }
}
