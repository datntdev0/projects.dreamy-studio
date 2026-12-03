export type PipelineStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type TaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface TaskRequest {
  chapterId: string;
  passage?: number | null;
  segmentId?: string;
}

export interface PipelineTask {
  id: number;
  chapterId: string;
  passage: number | null;
  segmentId: string | null;
  status: TaskStatus;
  progress: number;
  error: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PipelineSnapshot {
  id: number;
  novelId: number | null;
  projectId: number | null;
  kind: string;
  target: string;
  status: PipelineStatus;
  total: number;
  done: number;
  failed: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  tasks: PipelineTask[];
}

export type PipelineEvent =
  | { type: 'started'; pipeline: PipelineSnapshot }
  | { type: 'updated'; pipeline: PipelineSnapshot }
  | { type: 'task'; pipelineId: number; task: PipelineTask }
  | { type: 'finished'; pipeline: PipelineSnapshot };

export interface PipelineStartRequest {
  kind?: string;
  novelId?: number;
  projectId?: number;
  target?: string;
  lang?: string;
  tasks: TaskRequest[];
  params?: unknown;
}

export interface PipelineHistoryFilter {
  novelId?: number;
  projectId?: number;
  limit: number;
}

export interface PipelineOwner {
  novelId?: number;
  projectId?: number;
}

export interface PipelineTotals {
  count: number;
  done: number;
  total: number;
}

export function totalsOf(running: PipelineSnapshot[]): PipelineTotals {
  let done = 0;
  let total = 0;
  for (const pipeline of running) {
    done += pipeline.done + pipeline.failed;
    total += pipeline.total;
  }
  return { count: running.length, done, total };
}

export function comparePipelinesNewestFirst(a: PipelineSnapshot, b: PipelineSnapshot): number {
  return b.id - a.id;
}

function replaceTask(tasks: PipelineTask[], next: PipelineTask): PipelineTask[] {
  const result: PipelineTask[] = [];
  for (const task of tasks) {
    result.push(task.id === next.id ? next : task);
  }
  return result;
}

function taskTotals(tasks: PipelineTask[]): { done: number; failed: number } {
  let done = 0;
  let failed = 0;
  for (const task of tasks) {
    if (task.status === 'completed') {
      done += 1;
    }
    if (task.status === 'failed') {
      failed += 1;
    }
  }
  return { done, failed };
}

function withSnapshot(pipeline: PipelineSnapshot, next: PipelineSnapshot): PipelineSnapshot {
  return pipeline.id === next.id
    ? { ...pipeline, status: next.status, startedAt: next.startedAt }
    : pipeline;
}

function withTask(
  pipeline: PipelineSnapshot,
  pipelineId: number,
  task: PipelineTask,
): PipelineSnapshot {
  if (pipeline.id !== pipelineId) {
    return pipeline;
  }
  const tasks = replaceTask(pipeline.tasks, task);
  return { ...pipeline, ...taskTotals(tasks), tasks };
}

export function withoutPipeline(
  running: PipelineSnapshot[],
  pipelineId: number,
): PipelineSnapshot[] {
  return running.filter((pipeline) => pipeline.id !== pipelineId);
}

export function withStarted(
  running: PipelineSnapshot[],
  pipeline: PipelineSnapshot,
): PipelineSnapshot[] {
  return [...withoutPipeline(running, pipeline.id), pipeline];
}

export function trackPipeline(
  running: PipelineSnapshot[],
  event: PipelineEvent,
): PipelineSnapshot[] {
  switch (event.type) {
    case 'started':
      return withStarted(running, event.pipeline);
    case 'updated':
      return running.map((pipeline) => withSnapshot(pipeline, event.pipeline));
    case 'task':
      return running.map((pipeline) => withTask(pipeline, event.pipelineId, event.task));
    default:
      return withoutPipeline(running, event.pipeline.id);
  }
}
