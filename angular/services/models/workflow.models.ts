export type WorkflowTemplateId = 'audiobook';

export type WorkflowMode = 'auto' | 'checkpoint';

export type WorkflowStepId =
  | 'script'
  | 'voices'
  | 'audio'
  | 'lookbookDescription'
  | 'lookbookVisual'
  | 'beats'
  | 'images'
  | 'timeline';

export type WorkflowRunStatus =
  'running' | 'review' | 'paused' | 'failed' | 'completed' | 'cancelled';

export type WorkflowTaskState =
  'pending' | 'queued' | 'running' | 'verifying' | 'review' | 'done' | 'failed' | 'skipped';

export type WorkflowNarration = 'narrator' | 'cast';

export type WorkflowLookbookKind = 'character' | 'location' | 'artifact';

export type WorkflowWaitReason = 'step' | 'checkpoint' | 'lane';

export type WorkflowCheckLayer = 'code' | 'llm' | 'vision';

export type WorkflowControl = 'pause' | 'resume' | 'cancel' | 'retry' | 'skip' | 'rerun';

export type WorkflowDecision = 'approve' | 'regenerate';

export type WorkflowLogLevel = 'info' | 'ok' | 'warn' | 'err' | 'check';

export interface WorkflowChapter {
  id: string;
  seq: number;
  title: string;
}

export interface WorkflowIssue {
  code: string;
  message: string;
  target: string | null;
  label?: string | null;
}

export interface WorkflowCheck {
  layer: WorkflowCheckLayer;
  pass: boolean;
  score: number | null;
  issues: WorkflowIssue[];
}

export interface WorkflowTaskScope {
  chapterIds: string[];
  entryId: string | null;
}

export interface WorkflowTask {
  id: string;
  step: WorkflowStepId;
  scope: WorkflowTaskScope;
  label: string;
  state: WorkflowTaskState;
  progress: number;
  note: string;
  attempts: number;
  waitReason: WorkflowWaitReason | null;
  pipelineId: number | null;
  checks: WorkflowCheck[];
}

export interface WorkflowDeliverable {
  id: number;
  taskId: string;
  step: WorkflowStepId;
  summary: string;
  savedAt: string;
}

export interface WorkflowReview {
  id: number;
  taskId: string;
  step: WorkflowStepId;
  summary: string;
  checks: WorkflowCheck[];
  createdAt: string;
}

export interface WorkflowLogEntry {
  time: string;
  level: WorkflowLogLevel;
  step: WorkflowStepId | null;
  taskId: string | null;
  text: string;
}

export interface WorkflowRun {
  id: number;
  projectId: number;
  template: WorkflowTemplateId;
  mode: WorkflowMode;
  status: WorkflowRunStatus;
  overwrite: boolean;
  maxAttempts: number;
  beatSeconds: number;
  narration: WorkflowNarration;
  heading: boolean;
  pause: boolean;
  lookbookKinds: WorkflowLookbookKind[];
  chapters: WorkflowChapter[];
  steps: WorkflowStepId[];
  gates: WorkflowStepId[];
  planned: WorkflowStepId[];
  tasks: WorkflowTask[];
  deliverables: WorkflowDeliverable[];
  reviews: WorkflowReview[];
  activity: WorkflowLogEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowRunUpdatedEvent {
  type: 'runUpdated';
  run: WorkflowRun;
}

export type WorkflowEvent = WorkflowRunUpdatedEvent;

export interface WorkflowStartRequest {
  projectId: number;
  template: WorkflowTemplateId;
  mode: WorkflowMode;
  overwrite: boolean;
  maxAttempts: number;
  chapterIds: string[];
  beatSeconds: number;
  narration: WorkflowNarration;
  heading: boolean;
  pause: boolean;
  lookbookKinds: WorkflowLookbookKind[];
  steps: WorkflowStepId[];
  gates: WorkflowStepId[];
}

export interface WorkflowControlTarget {
  step?: WorkflowStepId;
  taskId?: string;
}

export function isWorkflowActive(run: WorkflowRun): boolean {
  return run.status === 'running' || run.status === 'review' || run.status === 'paused';
}

export function compareWorkflowsNewestFirst(left: WorkflowRun, right: WorkflowRun): number {
  return right.updatedAt.localeCompare(left.updatedAt);
}
