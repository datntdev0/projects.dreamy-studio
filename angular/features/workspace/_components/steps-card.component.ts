import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { StepsView } from '../workspace.models';
import { stepsPercent } from '../workspace.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workspace-steps-card',
  imports: [Icon, CoreModule],
  templateUrl: './steps-card.component.html',
  host: { 'data-testid': 'workspace-steps-card' },
})
export class WorkspaceStepsCard {
  readonly view = input.required<StepsView>();

  readonly status = computed(() => this.view().status);
  readonly percent = computed(() => stepsPercent(this.view().steps));
}
