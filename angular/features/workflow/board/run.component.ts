import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { WorkflowControl, WorkflowDecision } from '@services/models/workflow.models';
import { WorkflowLogEntry } from '@services/models/workflow.models';
import { WorkflowDeliverable, WorkflowReview, WorkflowRun } from '@services/models/workflow.models';
import { WorkflowStepId } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { formatClock, formatStamp, rangeText } from '@shared/utils/format';

import { WorkflowProgress } from '../workflow.models';
import { canCancel, canPause, canResume, canRetry, chapterOf } from '../workflow.rules';
import { recentDeliverables } from '../workflow.rules';
import { runningCell, runProgress, runSeqs, stepDef } from '../workflow.rules';
import { WORKFLOW_STATUS_BADGES, WORKFLOW_STATUS_KEYS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';
import { WorkflowBoardCell } from './cell.component';
import { WorkflowBoardChecks } from './checks.component';
import { WorkflowBoardMatrix } from './matrix.component';

const LOG_LEVELS: Record<WorkflowLogEntry['level'], string> = {
  info: 'INFO',
  ok: 'DONE',
  warn: 'WARN',
  err: 'FAIL',
  check: 'CHECK',
};

interface WorkflowCurrent {
  step: WorkflowStepId;
  seq: number;
  progress: number;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-run',
  host: { 'data-testid': 'workflow-board-run', class: 'contents' },
  imports: [Icon, CoreModule, WorkflowBoardCell, WorkflowBoardChecks, WorkflowBoardMatrix],
  templateUrl: './run.component.html',
})
export class WorkflowBoardRun {
  readonly workflows = inject(WorkflowService);

  readonly run = input.required<WorkflowRun>();
  readonly progress = computed(this.buildProgress.bind(this));
  readonly current = computed(this.buildCurrent.bind(this));
  readonly deliverables = computed(this.buildDeliverables.bind(this));
  readonly lastSaved = computed(this.buildLastSaved.bind(this));

  projectName(): string {
    return this.workflows.projectName(this.run().projectId);
  }

  rangeOf(): string {
    return rangeText(runSeqs(this.run()));
  }

  statusKey(): LanguageKey {
    return WORKFLOW_STATUS_KEYS[this.run().status];
  }

  statusBadge(): string {
    return WORKFLOW_STATUS_BADGES[this.run().status];
  }

  stepLabel(step: WorkflowStepId): LanguageKey {
    return stepDef(step).labelKey;
  }

  stepIcon(step: WorkflowStepId): string {
    return stepDef(step).icon;
  }

  moduleKey(step: WorkflowStepId): LanguageKey {
    return stepDef(step).moduleKey;
  }

  seqOf(chapterId: string | null): number | null {
    return chapterId === null ? null : (chapterOf(this.run(), chapterId)?.seq ?? null);
  }

  chapterTitle(chapterId: string): string {
    return chapterOf(this.run(), chapterId)?.title ?? '';
  }

  clock(iso: string): string {
    return formatClock(iso);
  }

  stamp(iso: string): string {
    return formatStamp(iso);
  }

  levelText(entry: WorkflowLogEntry): string {
    return LOG_LEVELS[entry.level];
  }

  scopeText(entry: WorkflowLogEntry): string {
    const seq = this.seqOf(entry.chapterId);
    const chapter = seq === null ? '' : `ch${String(seq).padStart(2, '0')}`;
    return [entry.step ?? '', chapter].filter(Boolean).join(' ');
  }

  canPause(): boolean {
    return canPause(this.run());
  }

  canResume(): boolean {
    return canResume(this.run());
  }

  canRetry(): boolean {
    return canRetry(this.run());
  }

  canCancel(): boolean {
    return canCancel(this.run());
  }

  control(action: WorkflowControl): void {
    void this.workflows.control(action);
  }

  resolve(review: WorkflowReview, decision: WorkflowDecision): void {
    void this.workflows.resolve(review.id, decision);
  }

  open(step: WorkflowStepId, chapterId: string): void {
    this.workflows.openStep(this.run(), step, chapterId);
  }

  private buildProgress(): WorkflowProgress {
    return runProgress(this.run());
  }

  private buildCurrent(): WorkflowCurrent | null {
    const cell = runningCell(this.run());
    const seq = cell ? this.seqOf(cell.chapterId) : null;
    return cell && seq !== null ? { step: cell.step, seq, progress: cell.progress } : null;
  }

  private buildDeliverables(): WorkflowDeliverable[] {
    return recentDeliverables(this.run());
  }

  private buildLastSaved(): string {
    const latest = this.deliverables()[0];
    return latest ? formatClock(latest.savedAt) : '';
  }
}
