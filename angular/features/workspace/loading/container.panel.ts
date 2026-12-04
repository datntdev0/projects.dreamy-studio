import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { WorkspaceStepsCard } from '../_components/steps-card.component';
import { LoadState } from '../workspace.models';
import { loadView } from '../workspace.rules';
import { WorkspaceService } from '../workspace.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workspace-loading-panel',
  imports: [Button, Icon, CoreModule, WorkspaceStepsCard],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'workspace-loading-panel', class: 'contents' },
})
export class WorkspaceLoadingPanel {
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
