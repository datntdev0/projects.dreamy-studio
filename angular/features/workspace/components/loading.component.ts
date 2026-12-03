import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { StepsCard } from '@features/setup/components/steps-card.component';
import { CoreModule } from '@shared/core.module';

import { LoadState } from '../workspace.models';
import { loadView } from '../workspace.rules';
import { WorkspaceService } from '../workspace.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workspace-loading',
  imports: [Button, Icon, CoreModule, StepsCard],
  templateUrl: './loading.component.html',
  host: { 'data-testid': 'workspace-loading' },
})
export class WorkspaceLoading {
  private readonly workspace = inject(WorkspaceService);

  readonly state = input.required<LoadState>();
  readonly view = computed(() => loadView(this.state()));
  readonly failed = computed(() => this.state().status === 'failed');

  cancel(): void {
    void this.workspace.cancel();
  }

  retry(): void {
    void this.workspace.retry();
  }

  back(): void {
    this.workspace.dismiss();
  }
}
