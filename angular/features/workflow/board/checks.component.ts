import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from '@components/icon';
import { WorkflowCheck } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { WORKFLOW_LAYER_KEYS } from '../workflow.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-checks',
  host: { 'data-testid': 'workflow-board-checks', class: 'block' },
  imports: [Icon, CoreModule],
  templateUrl: './checks.component.html',
})
export class WorkflowBoardChecks {
  readonly checks = input.required<WorkflowCheck[]>();

  layerKey(check: WorkflowCheck): LanguageKey {
    return WORKFLOW_LAYER_KEYS[check.layer];
  }

  scoreOf(check: WorkflowCheck): string {
    return check.score === null ? '' : check.score.toFixed(2);
  }
}
