import { computed, Injectable } from '@angular/core';
import { PipelineService } from '@features/pipeline/pipeline.service';
import { PipelineSnapshot } from '@services/models/pipeline.models';

function isRunning(pipeline: PipelineSnapshot): boolean {
  return pipeline.status === 'running';
}

@Injectable()
export class ConcurrentPipelineService extends PipelineService {
  override readonly running = computed(this.buildConcurrent.bind(this));

  private buildConcurrent(): PipelineSnapshot[] {
    return this.history().filter(isRunning);
  }
}
