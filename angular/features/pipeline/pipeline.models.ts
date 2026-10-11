import { PipelineSnapshot, PipelineStatus, PipelineTask } from '@services/models/pipeline.models';
import { PipelineRunMode, PipelineSchedule } from '@services/models/pipeline.models';
import { LanguageKey } from '@shared/language/language.models';

export type PipelineOutcome = PipelineStatus | 'review';

export type PipelineFilter = 'all' | PipelineOutcome;

export type PipelineLogLevel = 'info' | 'ok' | 'warn' | 'err';

export type PipelineGroupId = 'running' | 'today' | 'earlier';

export type PipelineCellState =
  'done' | 'review' | 'running' | 'verifying' | 'queued' | 'failed' | 'skipped';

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
  schedule: PipelineSchedule;
  stepKey: LanguageKey;
  subtaskKey: LanguageKey | null;
}

export interface PipelineScheduleLevel {
  nounKey: LanguageKey;
  mode: PipelineRunMode;
}

export interface PipelineScheduleBadge {
  text: string;
  icon: string;
}

export interface PipelineSubtaskCell {
  id: string;
  label: string;
  state: PipelineCellState;
  icon: string;
  attempt: string;
  tip: string;
}

export interface PipelineCounts {
  all: number;
  queued: number;
  running: number;
  completed: number;
  review: number;
  failed: number;
  cancelled: number;
}

export interface PipelineBar {
  completed: number;
  review: number;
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
  review: number;
  failed: number;
  running: number;
  total: number;
}

export interface PipelineKindStat {
  kind: string;
  icon: string;
  labelKey: LanguageKey;
  total: number;
  bar: PipelineBar;
}
