import { isWorkflowActive, WorkflowChapter } from '@services/models/workflow.models';
import { WorkflowControl, WorkflowDecision } from '@services/models/workflow.models';
import { WorkflowControlTarget, WorkflowReview } from '@services/models/workflow.models';
import { WorkflowRun, WorkflowStartRequest } from '@services/models/workflow.models';
import { WorkflowStepId, WorkflowTask } from '@services/models/workflow.models';
import type { Decorator } from '@storybook/angular-vite';

import { AUDIOBOOK_CLOUD_ACCOUNTS } from './audiobook.fixtures';
import { projectScreenHandlers } from './project-management.mocks';
import { IpcHandlers, withScreen } from './screen.mocks';
import { deliverableSummary, workflowChapterRows, workflowChaptersOf } from './workflow.fixtures';
import { workflowRunFixtures, workflowTaskLabel } from './workflow.fixtures';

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

function findTask(run: WorkflowRun, step: string, taskId: string): WorkflowTask | null {
  for (const task of run.tasks) {
    if (task.step === step && task.id === taskId) {
      return task;
    }
  }
  return null;
}

function seqOf(taskId: string): number {
  return Number(taskId.slice(3));
}

function queuedTask(step: WorkflowStepId, chapter: WorkflowChapter): WorkflowTask {
  return {
    id: chapter.id,
    step,
    scope: { chapterIds: [chapter.id], entryId: null },
    label: workflowTaskLabel(chapter),
    state: 'queued',
    progress: 0,
    note: '',
    attempts: 0,
    waitReason: 'lane',
    pipelineId: null,
    checks: [],
  };
}

function startTask(task: WorkflowTask, progress: number): void {
  task.state = 'running';
  task.progress = progress;
  task.attempts = 1;
  task.waitReason = null;
}

function planStep(run: WorkflowRun, step: WorkflowStepId): void {
  run.planned.push(step);
  const fresh = run.chapters.map(queuedTask.bind(null, step));
  run.tasks.push(...fresh);
  startTask(fresh[0], 4);
}

function startRun(state: WorkflowState, request: WorkflowStartRequest): WorkflowRun {
  const chapters = workflowChaptersOf(request.chapterIds);
  const time = now(state);
  const run: WorkflowRun = {
    id: state.nextId++,
    projectId: request.projectId,
    template: request.template,
    mode: request.mode,
    overwrite: request.overwrite,
    maxAttempts: request.maxAttempts,
    status: 'running',
    beatSeconds: request.beatSeconds,
    narration: request.narration,
    heading: request.heading,
    pause: request.pause,
    chapters,
    steps: request.steps,
    gates: request.gates,
    planned: [],
    tasks: [],
    deliverables: [],
    reviews: [],
    activity: [
      {
        time,
        level: 'info',
        step: null,
        taskId: null,
        text: `Workflow started for ${chapters.length} chapters (beat ${request.beatSeconds}s).`,
      },
    ],
    createdAt: time,
    updatedAt: time,
  };
  planStep(run, request.steps[0]);
  state.runs.unshift(run);
  return run;
}

function controlRun(
  state: WorkflowState,
  id: number,
  action: WorkflowControl,
  target: WorkflowControlTarget,
): WorkflowRun {
  const run = findRun(state, id);
  run.updatedAt = now(state);
  const task = target.step && target.taskId ? findTask(run, target.step, target.taskId) : null;
  if (action === 'pause') run.status = 'paused';
  if (action === 'resume') run.status = run.reviews.length > 0 ? 'review' : 'running';
  if (action === 'cancel') run.status = 'cancelled';
  if (action === 'retry') retryFailed(run);
  if (action === 'skip' && task) skipTask(run, task);
  if (action === 'rerun' && task) rerunTask(run, task);
  run.activity.push({
    time: run.updatedAt,
    level: 'info',
    step: target.step ?? null,
    taskId: target.taskId ?? null,
    text: controlText(action),
  });
  return run;
}

function controlText(action: WorkflowControl): string {
  if (action === 'skip') return 'Skipped by you; finish it in the module.';
  if (action === 'rerun') return 'Queued again by you.';
  return `Workflow ${action === 'retry' ? 'retried' : action + 'd'} by you.`;
}

function rerunTask(run: WorkflowRun, task: WorkflowTask): void {
  const chapter = run.chapters.find(isChapterOf.bind(null, task));
  if (chapter) Object.assign(task, queuedTask(task.step, chapter));
}

function isChapterOf(task: WorkflowTask, chapter: WorkflowChapter): boolean {
  return chapter.id === task.id;
}

function skipTask(run: WorkflowRun, task: WorkflowTask): void {
  task.state = 'skipped';
  task.waitReason = null;
  run.reviews = run.reviews.filter(isOtherTaskReview.bind(null, task));
  if (run.reviews.length === 0 && run.status === 'review') run.status = 'running';
}

function isOtherTaskReview(task: WorkflowTask, review: WorkflowReview): boolean {
  return review.taskId !== task.id || review.step !== task.step;
}

function retryFailed(run: WorkflowRun): void {
  for (const task of run.tasks) {
    if (task.state === 'failed') {
      task.state = 'running';
      task.progress = 26;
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
  const task = findTask(run, review.step, review.taskId);
  run.updatedAt = now(state);
  if (task && decision === 'approve') {
    approveTask(run, task);
  } else if (task) {
    startTask(task, 0);
    task.checks = [];
  }
  run.activity.push({
    time: run.updatedAt,
    level: decision === 'approve' ? 'ok' : 'info',
    step: review.step,
    taskId: review.taskId,
    text: decision === 'approve' ? 'Approved and saved.' : 'Sent back to regenerate.',
  });
  if (run.reviews.length === 0 && run.status === 'review') run.status = 'running';
  return run;
}

function approveTask(run: WorkflowRun, task: WorkflowTask): void {
  task.state = 'done';
  task.note = '';
  run.deliverables.push({
    id: run.id * 1000 + run.deliverables.length + 50,
    taskId: task.id,
    step: task.step,
    summary: deliverableSummary(task.step, seqOf(task.id)),
    savedAt: run.updatedAt,
  });
  const waiting = run.tasks.find(isQueuedOfStep.bind(null, task.step));
  if (waiting) {
    startTask(waiting, 3);
    return;
  }
  planNextStep(run, task.step);
}

function planNextStep(run: WorkflowRun, step: WorkflowStepId): void {
  const settled = run.tasks.every(isSettledOutsideStep.bind(null, step));
  const next = run.steps[run.steps.indexOf(step) + 1];
  if (settled && next && !run.planned.includes(next)) planStep(run, next);
}

function isSettledOutsideStep(step: WorkflowStepId, task: WorkflowTask): boolean {
  return task.step !== step || task.state === 'done' || task.state === 'skipped';
}

function isQueuedOfStep(step: WorkflowStepId, task: WorkflowTask): boolean {
  return task.step === step && task.state === 'queued';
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
