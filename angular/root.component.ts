import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { WorkspaceLoadingPanel } from '@features/workspace/loading/container.panel';
import { LoadState } from '@features/workspace/workspace.models';
import { WorkspaceService } from '@features/workspace/workspace.service';
import { TooltipLayer } from '@shared/tooltip/tooltip-layer.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-root',
  imports: [RouterOutlet, WorkspaceLoadingPanel, TooltipLayer],
  templateUrl: './root.component.html',
})
export class AppComponent {
  private readonly workspace = inject(WorkspaceService);

  readonly switching = computed(this.switchingState.bind(this));

  private switchingState(): LoadState | null {
    const state = this.workspace.state();
    return state?.origin === 'switch' ? state : null;
  }
}
