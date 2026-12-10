import { isWorkflowActive, WorkflowCell } from '@services/models/workflow.models';
import { WorkflowControl, WorkflowDecision } from '@services/models/workflow.models';
import { WorkflowControlTarget, WorkflowReview } from '@services/models/workflow.models';
import { WorkflowRun, WorkflowStartRequest } from '@services/models/workflow.models';
import { WorkflowStepId } from '@services/models/workflow.models';
import type { Decorator } from '@storybook/angular-vite';

import { AUDIOBOOK_CLOUD_ACCOUNTS } from './audiobook.fixtures';
import { projectScreenHandlers } from './project-management.mocks';
import { IpcHandlers, withScreen } from './screen.mocks';
import { deliverableSummary, workflowChapterRows, workflowChaptersOf } from './workflow.fixtures';
import { workflowRunFixtures } from './workflow.fixtures';

export interface WorkflowScenario {
  empty?: boolean;
}

interface WorkflowState {
  runs: WorkflowRun[];
  nextId: number;
  clock: number;
}

function now(state: WorkflowState): string {
  state.clock += 1;
  const minute = String(state.clock % 60).padStart(2, '0');
  return `2026-12-09T${String(14 + Math.floor(state.clock / 60)).padStart(2, '0')}:${minute}:00Z`;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function findRun(state: WorkflowState, id: number): WorkflowRun {
  for (const run of state.runs) {
    if (run.id === id) {
      return run;
    }
  }
  throw new Error(`Workflow ${id} not found`);
}

function findCell(run: WorkflowRun, chapterId: string, step: string): WorkflowCell | null {
  for (const cell of run.cells) {
    if (cell.chapterId === chapterId && cell.step === step) {
      return cell;
    }
  }
  return null;
}

function nextCell(run: WorkflowRun, cell: WorkflowCell): WorkflowCell | null {
  const step = run.steps[run.steps.indexOf(cell.step) + 1];
  return step ? findCell(run, cell.chapterId, step) : null;
}

function seqOf(chapterId: string): number {
  return Number(chapterId.slice(3));
}

function startRun(state: WorkflowState, request: WorkflowStartRequest): WorkflowRun {
  const chapters = workflowChaptersOf(request.chapterIds);
  const time = now(state);
  const cells: WorkflowCell[] = [];
  for (const chapter of chapters) {
    for (const step of request.steps) {
      cells.push(queuedCell(chapter.id, step));
    }
  }
  cells[0].state = 'running';
  cells[0].progress = 4;
  cells[0].attempts = 1;
  cells[0].waitReason = null;
  const run: WorkflowRun = {
    id: state.nextId++,
    projectId: request.projectId,
    template: request.template,
    mode: request.mode,
    order: request.order,
    maxAttempts: request.maxAttempts,
    status: 'running',
    beatSeconds: request.beatSeconds,
    narration: request.narration,
    heading: request.heading,
    pause: request.pause,
    chapters,
    steps: request.steps,
    gates: request.gates,
    cells,
    deliverables: [],
    reviews: [],
    activity: [
      {
        time,
        level: 'info',
        step: null,
        chapterId: null,
        text: `Workflow started for ${chapters.length} chapters (beat ${request.beatSeconds}s).`,
      },
    ],
    createdAt: time,
    updatedAt: time,
  };
  state.runs.unshift(run);
  return run;
}

function queuedCell(chapterId: string, step: WorkflowStepId): WorkflowCell {
  return {
    chapterId,
    step,
    state: 'queued',
    progress: 0,
    note: '',
    attempts: 0,
    waitReason: 'previous',
    pipelineId: null,
    checks: [],
  };
}

function controlRun(
  state: WorkflowState,
  id: number,
  action: WorkflowControl,
  target: WorkflowControlTarget,
): WorkflowRun {
  const run = findRun(state, id);
  run.updatedAt = now(state);
  const cell =
    target.chapterId && target.step ? findCell(run, target.chapterId, target.step) : null;
  if (action === 'pause') run.status = 'paused';
  if (action === 'resume') run.status = run.reviews.length > 0 ? 'review' : 'running';
  if (action === 'cancel') run.status = 'cancelled';
  if (action === 'retry') retryFailed(run);
  if (action === 'reorder' && target.order) run.order = target.order;
  if (action === 'prioritize') prioritizeChapter(run, target.chapterId ?? '');
  if (action === 'skip' && cell) skipCell(run, cell);
  if (action === 'rerun' && cell) Object.assign(cell, queuedCell(cell.chapterId, cell.step));
  run.activity.push({
    time: run.updatedAt,
    level: 'info',
    step: target.step ?? null,
    chapterId: target.chapterId ?? null,
    text: controlText(action, target),
  });
  return run;
}

function controlText(action: WorkflowControl, target: WorkflowControlTarget): string {
  if (action === 'reorder') return `Run order changed to ${target.order}.`;
  if (action === 'prioritize') return 'Chapter moved to the front of every lane.';
  if (action === 'skip') return 'Skipped by you; finish it in the module.';
  if (action === 'rerun') return 'Queued again by you.';
  return `Workflow ${action === 'retry' ? 'retried' : action + 'd'} by you.`;
}

function prioritizeChapter(run: WorkflowRun, chapterId: string): void {
  for (const chapter of run.chapters) {
    chapter.priority = chapter.id === chapterId ? 1 : 0;
  }
}

function skipCell(run: WorkflowRun, cell: WorkflowCell): void {
  cell.state = 'skipped';
  cell.waitReason = null;
  run.reviews = run.reviews.filter(isOtherCellReview.bind(null, cell));
  if (run.reviews.length === 0 && run.status === 'review') run.status = 'running';
}

function isOtherCellReview(cell: WorkflowCell, review: WorkflowReview): boolean {
  return review.chapterId !== cell.chapterId || review.step !== cell.step;
}

function retryFailed(run: WorkflowRun): void {
  for (const cell of run.cells) {
    if (cell.state === 'failed') {
      cell.state = 'running';
      cell.progress = 26;
    }
  }
  run.status = 'running';
}

function resolveReview(
  state: WorkflowState,
  id: number,
  reviewId: number,
  decision: WorkflowDecision,
): WorkflowRun {
  const run = findRun(state, id);
  const review = run.reviews.find(isReview.bind(null, reviewId));
  if (!review) return run;
  run.reviews = run.reviews.filter(isOtherReview.bind(null, reviewId));
  const cell = findCell(run, review.chapterId, review.step);
  run.updatedAt = now(state);
  if (cell && decision === 'approve') {
    approveCell(run, cell);
  } else if (cell) {
    cell.state = 'running';
    cell.progress = 0;
    cell.attempts = 1;
    cell.checks = [];
  }
  run.activity.push({
    time: run.updatedAt,
    level: decision === 'approve' ? 'ok' : 'info',
    step: review.step,
    chapterId: review.chapterId,
    text: decision === 'approve' ? 'Approved and saved.' : 'Sent back to regenerate.',
  });
  if (run.reviews.length === 0 && run.status === 'review') run.status = 'running';
  return run;
}

function approveCell(run: WorkflowRun, cell: WorkflowCell): void {
  cell.state = 'done';
  cell.note = '';
  run.deliverables.push({
    id: run.id * 1000 + run.deliverables.length + 50,
    chapterId: cell.chapterId,
    step: cell.step,
    summary: deliverableSummary(cell.step, seqOf(cell.chapterId)),
    savedAt: run.updatedAt,
  });
  const next = nextCell(run, cell);
  if (next && next.state === 'queued') {
    next.state = 'running';
    next.progress = 3;
    next.attempts = 1;
    next.waitReason = null;
  }
}

function isReview(id: number, review: { id: number }): boolean {
  return review.id === id;
}

function isOtherReview(id: number, review: { id: number }): boolean {
  return review.id !== id;
}

function clearFinishedRuns(state: WorkflowState): number {
  const total = state.runs.length;
  state.runs = state.runs.filter(isWorkflowActive);
  return total - state.runs.length;
}

function workflowHandlers(state: WorkflowState): IpcHandlers {
  return {
    novel_chapters: (args) =>
      Number(args['novelId']) === 1 ? workflowChapterRows() : workflowChapterRows().slice(0, 8),
    workflow_run_list: () => clone(state.runs),
    workflow_run_subscribe: () => undefined,
    workflow_history_clear: () => clearFinishedRuns(state),
    workflow_run_start: (args) => clone(startRun(state, args as unknown as WorkflowStartRequest)),
    workflow_run_control: (args) =>
      clone(
        controlRun(
          state,
          Number(args['runId']),
          args['action'] as WorkflowControl,
          args as WorkflowControlTarget,
        ),
      ),
    workflow_review_resolve: (args) =>
      clone(
        resolveReview(
          state,
          Number(args['runId']),
          Number(args['reviewId']),
          args['decision'] as WorkflowDecision,
        ),
      ),
  };
}

export function withWorkflows(scenario: WorkflowScenario = {}): { decorators: Decorator[] } {
  const state: WorkflowState = {
    runs: scenario.empty ? [] : workflowRunFixtures(),
    nextId: 200,
    clock: 0,
  };
  const handlers = { ...projectScreenHandlers({ modules: [] }), ...workflowHandlers(state) };
  return withScreen(handlers, AUDIOBOOK_CLOUD_ACCOUNTS);
}
