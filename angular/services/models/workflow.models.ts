export type WorkflowTemplateId = 'audiobook';

export type WorkflowMode = 'auto' | 'checkpoint';

export type WorkflowStepId =
  'script' | 'voices' | 'audio' | 'lookbook' | 'beats' | 'images' | 'timeline';

export type WorkflowRunStatus =
  'running' | 'review' | 'paused' | 'failed' | 'completed' | 'cancelled';

export type WorkflowCellState =
  'pending' | 'queued' | 'running' | 'verifying' | 'review' | 'done' | 'failed' | 'skipped';

export type WorkflowOrder = 'pipelined' | 'chapter' | 'step';

export type WorkflowNarration = 'narrator' | 'cast';

export type WorkflowWaitReason = 'previous' | 'checkpoint' | 'lane' | 'chapter' | 'step';

export type WorkflowCheckLayer = 'code' | 'llm' | 'vision';

export type WorkflowControl =
  'pause' | 'resume' | 'cancel' | 'retry' | 'reorder' | 'prioritize' | 'skip' | 'rerun';

export type WorkflowDecision = 'approve' | 'regenerate';

export type WorkflowLogLevel = 'info' | 'ok' | 'warn' | 'err' | 'check';

export interface WorkflowChapter {
  id: string;
  seq: number;
  title: string;
  priority: number;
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

export interface WorkflowCell {
  chapterId: string;
  step: WorkflowStepId;
  state: WorkflowCellState;
  progress: number;
  note: string;
  attempts: number;
  waitReason: WorkflowWaitReason | null;
  pipelineId: number | null;
  checks: WorkflowCheck[];
}

export interface WorkflowDeliverable {
  id: number;
  chapterId: string;
  step: WorkflowStepId;
  summary: string;
  savedAt: string;
}

export interface WorkflowReview {
  id: number;
  chapterId: string;
  step: WorkflowStepId;
  summary: string;
  checks: WorkflowCheck[];
  createdAt: string;
}

export interface WorkflowLogEntry {
  time: string;
  level: WorkflowLogLevel;
  step: WorkflowStepId | null;
  chapterId: string | null;
  text: string;
}

export interface WorkflowRun {
  id: number;
  projectId: number;
  template: WorkflowTemplateId;
  mode: WorkflowMode;
  status: WorkflowRunStatus;
  order: WorkflowOrder;
  maxAttempts: number;
  beatSeconds: number;
  narration: WorkflowNarration;
  heading: boolean;
  pause: boolean;
  chapters: WorkflowChapter[];
  steps: WorkflowStepId[];
  gates: WorkflowStepId[];
  cells: WorkflowCell[];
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
  order: WorkflowOrder;
  maxAttempts: number;
  chapterIds: string[];
  beatSeconds: number;
  narration: WorkflowNarration;
  heading: boolean;
  pause: boolean;
  steps: WorkflowStepId[];
  gates: WorkflowStepId[];
}

export interface WorkflowControlTarget {
  order?: WorkflowOrder;
  chapterId?: string;
  step?: WorkflowStepId;
}

export function isWorkflowActive(run: WorkflowRun): boolean {
  return run.status === 'running' || run.status === 'review' || run.status === 'paused';
}

export function compareWorkflowsNewestFirst(left: WorkflowRun, right: WorkflowRun): number {
  return right.updatedAt.localeCompare(left.updatedAt);
}
