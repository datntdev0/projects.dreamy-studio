import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { PipelineEvent, PipelineHistoryFilter, PipelineSnapshot } from './models/pipeline.models';
import { PipelineLogLine, PipelineStartRequest } from './models/pipeline.models';

@Injectable({ providedIn: 'root' })
export class PipelineStoreService {
  private readonly ipc = inject(DesktopIpcService);

  start(
    request: PipelineStartRequest,
    onEvent: (event: PipelineEvent) => void,
  ): Promise<PipelineSnapshot> {
    return this.ipc.invoke<PipelineSnapshot>('pipeline_start', {
      ...request,
      onEvent: this.ipc.channel<PipelineEvent>(onEvent),
    });
  }

  cancel(pipelineId: number): Promise<boolean> {
    return this.ipc.invoke<boolean>('pipeline_cancel', { pipelineId });
  }

  historyList(filter: PipelineHistoryFilter): Promise<PipelineSnapshot[]> {
    return this.ipc.invoke<PipelineSnapshot[]>('pipeline_history_list', { ...filter });
  }

  logList(pipelineId: number, after: number): Promise<PipelineLogLine[]> {
    return this.ipc.invoke<PipelineLogLine[]>('pipeline_log_list', { pipelineId, after });
  }

  historyClear(): Promise<number> {
    return this.ipc.invoke<number>('pipeline_history_clear');
  }
}
