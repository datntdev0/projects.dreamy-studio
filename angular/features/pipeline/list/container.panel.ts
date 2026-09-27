import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { PIPELINE_KINDS } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';
import { PipelineListItem } from './item.component';

const CLOCK_MS = 1000;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-list-panel',
  host: { 'data-testid': 'pipeline-list-panel', class: 'contents' },
  imports: [Icon, CoreModule, PipelineListItem],
  templateUrl: './container.panel.html',
})
export class PipelineListPanel implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  readonly pipelines = inject(PipelineService);
  readonly kinds = Object.values(PIPELINE_KINDS);
  readonly now = signal(Date.now());

  ngOnInit(): void {
    const timer = setInterval(this.tick.bind(this), CLOCK_MS);
    this.destroyRef.onDestroy(clearInterval.bind(null, timer));
  }

  private tick(): void {
    this.now.set(Date.now());
  }
}
