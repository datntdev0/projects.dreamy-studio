import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { WorkflowCell, WorkflowCellState, WorkflowRun } from '@services/models/workflow.models';
import { WorkflowStepId } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { WorkflowMatrixRow, WorkflowStageSpan, WorkflowStepDef } from '../workflow.models';
import { matrixRows, stageSpans, stepDef, WORKFLOW_CELL_ICONS } from '../workflow.rules';
import { canCancel, WORKFLOW_CELL_KEYS, WORKFLOW_WAIT_KEYS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';

const LEGEND: WorkflowCellState[] = [
  'done',
  'running',
  'verifying',
  'review',
  'queued',
  'failed',
  'skipped',
  'pending',
];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-matrix',
  host: { 'data-testid': 'workflow-board-matrix', class: 'block min-w-0' },
  imports: [Icon, CoreModule],
  templateUrl: './matrix.component.html',
})
export class WorkflowBoardMatrix {
  private readonly workflows = inject(WorkflowService);
  private readonly language = inject(LanguageService);

  readonly run = input.required<WorkflowRun>();
  readonly legend = LEGEND;
  readonly steps = computed(this.buildSteps.bind(this));
  readonly spans = computed(this.buildSpans.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
  readonly columns = computed(this.buildColumns.bind(this));

  isGated(step: WorkflowStepId): boolean {
    return this.run().gates.includes(step);
  }

  cellKey(state: WorkflowCellState): LanguageKey {
    return WORKFLOW_CELL_KEYS[state];
  }

  cellIcon(state: WorkflowCellState): string {
    return WORKFLOW_CELL_ICONS[state];
  }

  isSelected(cell: WorkflowCell): boolean {
    const ref = this.workflows.selectedCell();
    return ref !== null && ref.chapterId === cell.chapterId && ref.step === cell.step;
  }

  canControl(): boolean {
    return canCancel(this.run());
  }

  cellTitle(cell: WorkflowCell): string {
    const parts = [
      this.language.translate(stepDef(cell.step).labelKey),
      this.language.translate(WORKFLOW_CELL_KEYS[cell.state]),
    ];
    if (cell.attempts > 0) {
      parts.push(
        this.language.translate('workflow.cell.attemptsValue', {
          count: cell.attempts,
          max: this.run().maxAttempts + 1,
        }),
      );
    }
    if (cell.waitReason) {
      parts.push(this.language.translate(WORKFLOW_WAIT_KEYS[cell.waitReason]));
    }
    if (cell.note) {
      parts.push(cell.note);
    }
    return parts.join(' · ');
  }

  select(cell: WorkflowCell): void {
    const ref = { chapterId: cell.chapterId, step: cell.step };
    this.workflows.selectCell(this.isSelected(cell) ? null : ref);
  }

  prioritize(chapterId: string): void {
    void this.workflows.control('prioritize', { chapterId });
  }

  private buildSteps(): WorkflowStepDef[] {
    return this.run().steps.map(stepDef);
  }

  private buildSpans(): WorkflowStageSpan[] {
    return stageSpans(this.run().steps);
  }

  private buildRows(): WorkflowMatrixRow[] {
    return matrixRows(this.run());
  }

  private buildColumns(): string {
    return `minmax(180px, 1.6fr) repeat(${this.run().steps.length}, minmax(64px, 1fr))`;
  }
}
