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
