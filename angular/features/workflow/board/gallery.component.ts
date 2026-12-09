import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { WorkflowStepId } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { WorkflowCardDef, WorkflowStage } from '../workflow.models';
import { stepDef, WORKFLOW_CARDS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';

interface WorkflowPrinciple {
  id: string;
  icon: string;
  titleKey: LanguageKey;
  bodyKey: LanguageKey;
}

const PRINCIPLES: WorkflowPrinciple[] = [
  {
    id: 'assistant',
    icon: 'spark',
    titleKey: 'workflow.how.assistant',
    bodyKey: 'workflow.how.assistant.body',
  },
  {
    id: 'checkpoint',
    icon: 'eye',
    titleKey: 'workflow.how.checkpoint',
    bodyKey: 'workflow.how.checkpoint.body',
  },
  { id: 'save', icon: 'save', titleKey: 'workflow.how.save', bodyKey: 'workflow.how.save.body' },
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-gallery',
  host: { 'data-testid': 'workflow-board-gallery', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './gallery.component.html',
})
export class WorkflowBoardGallery {
  private readonly workflows = inject(WorkflowService);

  readonly cards = WORKFLOW_CARDS;
  readonly principles = PRINCIPLES;

  start(card: WorkflowCardDef): void {
    if (card.available) {
      void this.workflows.compose();
    }
  }

  iconOf(step: WorkflowStepId): string {
    return stepDef(step).icon;
  }

  labelOf(step: WorkflowStepId): LanguageKey {
    return stepDef(step).labelKey;
  }

  stageOf(step: WorkflowStepId): WorkflowStage {
    return stepDef(step).stage;
  }
}
