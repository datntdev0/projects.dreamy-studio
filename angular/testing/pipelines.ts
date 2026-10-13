import { PipelineSnapshot, PipelineStatus, PipelineTask } from '@services/models/pipeline.models';
import { TaskStatus } from '@services/models/pipeline.models';

import { CHAPTER_ID } from './novel-fixtures';

export interface PipelineScope {
  kind: string;
  novelId: number;
  target: string;
}

export const PIPELINE_ID = 7;

export function pipelineTask(
  status: TaskStatus,
  progress: number,
  chapterId: string = CHAPTER_ID,
): PipelineTask {
  return {
    id: 1,
    chapterId,
    passage: null,
    segmentId: null,
    label: '',
    status,
    phase: null,
    progress,
    error: '',
    result: '',
    checks: [],
    attempts: 1,
    session: '',
    startedAt: null,
    finishedAt: null,
    subtasks: [],
  };
}

export function pipelineSnapshot(
  scope: PipelineScope,
  status: PipelineStatus,
  task: PipelineTask,
): PipelineSnapshot {
  return {
    id: PIPELINE_ID,
    novelId: scope.novelId,
    projectId: null,
    kind: scope.kind,
    target: scope.target,
    status,
    total: 1,
    done: task.status === 'completed' ? 1 : 0,
    failed: 0,
    createdAt: '2026-12-01T10:00:00Z',
    startedAt: null,
    finishedAt: null,
    params: {},
    tasks: [task],
  };
}
