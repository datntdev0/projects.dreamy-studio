import { PipelineSnapshot, PipelineStatus, PipelineTask } from '@services/models/pipeline.models';
import { TaskStatus } from '@services/models/pipeline.models';
import { LanguageKey } from '@shared/language/language.models';

export type PipelineFilter = 'all' | PipelineStatus;

export type PipelineLogLevel = 'info' | 'ok' | 'warn' | 'err';

export type PipelineGroupId = 'running' | 'today' | 'earlier';

export type PipelineCellState = 'done' | 'running' | 'queued' | 'failed' | 'skipped';

export type PipelineEngine = 'llm' | 'tts' | 'tti' | 'code';

export type PipelineLogKind =
  | 'started'
  | 'taskStarted'
  | 'taskRunning'
  | 'taskDone'
  | 'taskFailed'
  | 'taskCancelled'
  | 'finished';

export interface PipelineLogEntry {
  time: string;
  level: PipelineLogLevel;
  kind: PipelineLogKind;
  task: PipelineTask | null;
}

export interface PipelineGroup {
  id: PipelineGroupId;
  labelKey: LanguageKey;
  pipelines: PipelineSnapshot[];
}

export interface PipelineConsoleRow {
  key: string;
  time: string;
  level: PipelineLogLevel;
  scope: string;
  text: string;
}

export interface PipelineKindMeta {
  icon: string;
  labelKey: LanguageKey;
  engines: PipelineEngine[];
}

export interface PipelineCounts {
  all: number;
  queued: number;
  running: number;
  completed: number;
  failed: number;
  cancelled: number;
}

export interface PipelineBar {
  completed: number;
  failed: number;
  running: number;
}

export interface PipelineSpan {
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PipelineChapter {
  seq: number;
  title: string;
}

export interface PipelineTally {
  done: number;
  failed: number;
  total: number;
}

export interface PipelineTaskGroup {
  chapterId: string;
  tasks: PipelineTask[];
  status: TaskStatus;
  total: number;
  done: number;
  failed: number;
  running: number;
  startedAt: string | null;
  finishedAt: string | null;
  savedAt: string | null;
}

export interface PipelineKindStat {
  kind: string;
  icon: string;
  labelKey: LanguageKey;
  total: number;
  bar: PipelineBar;
}
