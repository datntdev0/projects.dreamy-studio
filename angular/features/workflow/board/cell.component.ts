import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { WorkflowCell, WorkflowRun } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { WorkflowStepDef } from '../workflow.models';
import { cellOf, chapterOf, stepDef, WORKFLOW_CELL_KEYS } from '../workflow.rules';
import { WORKFLOW_WAIT_KEYS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';
import { WorkflowBoardChecks } from './checks.component';

const RERUNNABLE: WorkflowCell['state'][] = ['done', 'failed', 'review', 'skipped'];

const SKIPPABLE: WorkflowCell['state'][] = ['pending', 'queued', 'failed', 'review'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-cell',
  host: { 'data-testid': 'workflow-board-cell', class: 'block' },
  imports: [Icon, CoreModule, WorkflowBoardChecks],
  templateUrl: './cell.component.html',
})
export class WorkflowBoardCell {
  readonly workflows = inject(WorkflowService);

  readonly run = input.required<WorkflowRun>();
  readonly cell = computed(this.buildCell.bind(this));
  readonly step = computed(this.buildStep.bind(this));
  readonly seq = computed(this.buildSeq.bind(this));
  readonly title = computed(this.buildTitle.bind(this));

  stateKey(): LanguageKey | null {
    const cell = this.cell();
    return cell ? WORKFLOW_CELL_KEYS[cell.state] : null;
  }

  waitKey(): LanguageKey | null {
    const reason = this.cell()?.waitReason ?? null;
    return reason === null ? null : WORKFLOW_WAIT_KEYS[reason];
  }

  canRerun(): boolean {
    const cell = this.cell();
    return cell !== null && RERUNNABLE.includes(cell.state);
  }

  canSkip(): boolean {
    const cell = this.cell();
    return cell !== null && SKIPPABLE.includes(cell.state);
  }

  open(): void {
    const cell = this.cell();
    if (cell) {
      this.workflows.openStep(this.run(), cell.step, cell.chapterId);
    }
  }

  rerun(): void {
    this.act('rerun');
  }

  skip(): void {
    this.act('skip');
  }

  close(): void {
    this.workflows.selectCell(null);
  }

  private act(action: 'rerun' | 'skip'): void {
    const cell = this.cell();
    if (cell) {
      void this.workflows.control(action, { chapterId: cell.chapterId, step: cell.step });
    }
  }

  private buildCell(): WorkflowCell | null {
    const ref = this.workflows.selectedCell();
    return ref ? cellOf(this.run(), ref.chapterId, ref.step) : null;
  }

  private buildStep(): WorkflowStepDef | null {
    const cell = this.cell();
    return cell ? stepDef(cell.step) : null;
  }

  private buildSeq(): number {
    const cell = this.cell();
    return cell ? (chapterOf(this.run(), cell.chapterId)?.seq ?? 0) : 0;
  }

  private buildTitle(): string {
    const cell = this.cell();
    return cell ? (chapterOf(this.run(), cell.chapterId)?.title ?? '') : '';
  }
}
