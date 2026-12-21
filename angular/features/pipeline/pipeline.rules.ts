import { PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { comparePipelinesNewestFirst } from '@services/models/pipeline.models';
import { PipelineLogLine } from '@services/models/pipeline.models';
import { PipelineCheck, PipelineCheckLayer } from '@services/models/pipeline.models';
import { PipelineIssue, PipelineStartRequest, TaskRequest } from '@services/models/pipeline.models';
import { PipelineRunMode, PipelineSchedule } from '@services/models/pipeline.models';
import { PipelineRunPhase } from '@services/models/pipeline.models';
import { PipelineSubtask, SubtaskRequest, TaskStatus } from '@services/models/pipeline.models';
import { ProjectModuleId } from '@services/models/project.models';
import { LanguageKey } from '@shared/language/language.models';
import { formatStamp } from '@shared/utils/format';

import { PipelineBar, PipelineCounts, PipelineFilter, PipelineKindMeta } from './pipeline.models';
import { PipelineOutcome } from './pipeline.models';
import { PipelineLogEntry, PipelineLogKind, PipelineLogLevel } from './pipeline.models';
import { PipelineScheduleLevel, PipelineSpan, PipelineTally } from './pipeline.models';
import { PipelineConsoleRow, PipelineGroup, PipelineGroupId } from './pipeline.models';
import { PipelineCellState, PipelineEngine, PipelineKindStat } from './pipeline.models';

export const PIPELINE_FILTERS: PipelineFilter[] = [
  'all',
  'queued',
  'running',
  'completed',
  'review',
  'failed',
  'cancelled',
];

export const PIPELINE_FILTER_KEYS: Record<PipelineFilter, LanguageKey> = {
  all: 'common.allStatuses',
  queued: 'pipeline.status.queued',
  running: 'pipeline.status.running',
  completed: 'pipeline.status.completed',
  review: 'pipeline.status.review',
  failed: 'pipeline.status.failed',
  cancelled: 'pipeline.status.cancelled',
};

export const PIPELINE_STATUS_KEYS: Record<PipelineOutcome, LanguageKey> = {
  queued: 'pipeline.status.queued',
  running: 'pipeline.status.running',
  completed: 'pipeline.status.completed',
  review: 'pipeline.status.review',
  failed: 'pipeline.status.failed',
  cancelled: 'pipeline.status.cancelled',
};

export const PIPELINE_STATUS_BADGES: Record<PipelineOutcome, string> = {
  queued: 'badge-info',
  running: 'badge-running',
  completed: 'badge-success',
  review: 'badge-warning',
  failed: 'badge-danger',
  cancelled: 'badge-warning',
};

const CONCURRENT_STEPS: PipelineSchedule = { steps: 'concurrent', subtasks: null };

const SEQUENTIAL_STEPS: PipelineSchedule = { steps: 'sequential', subtasks: null };

const SEQUENTIAL_STEPS_CONCURRENT_SUBTASKS: PipelineSchedule = {
  steps: 'sequential',
  subtasks: 'concurrent',
};

const CONCURRENT_STEPS_SEQUENTIAL_SUBTASKS: PipelineSchedule = {
  steps: 'concurrent',
  subtasks: 'sequential',
};

const SEQUENTIAL_STEPS_SEQUENTIAL_SUBTASKS: PipelineSchedule = {
  steps: 'sequential',
  subtasks: 'sequential',
};

const FALLBACK_STEP_KEY: LanguageKey = 'pipeline.noun.step';

export const EXPORTER_KIND = 'exporter';

export const PIPELINE_KINDS: Record<string, PipelineKindMeta> = {
  translation: {
    icon: 'lang',
    labelKey: 'common.translate',
    engines: ['llm'],
    schedule: CONCURRENT_STEPS,
    stepKey: 'pipeline.noun.chapter',
    subtaskKey: null,
  },
  analysis: {
    icon: 'graph',
    labelKey: 'common.analysis',
    engines: ['llm'],
    schedule: SEQUENTIAL_STEPS_CONCURRENT_SUBTASKS,
    stepKey: 'pipeline.noun.batch',
    subtaskKey: 'pipeline.noun.chapter',
  },
  audio: {
    icon: 'mic',
    labelKey: 'pipeline.kind.audio',
    engines: ['tts'],
    schedule: SEQUENTIAL_STEPS_CONCURRENT_SUBTASKS,
    stepKey: 'pipeline.noun.unit',
    subtaskKey: 'pipeline.noun.segment',
  },
  [EXPORTER_KIND]: {
    icon: 'film',
    labelKey: 'project.module.exporter',
    engines: ['code'],
    schedule: SEQUENTIAL_STEPS_SEQUENTIAL_SUBTASKS,
    stepKey: 'pipeline.noun.export',
    subtaskKey: 'pipeline.noun.stage',
  },
  canvas: {
    icon: 'nodes',
    labelKey: 'pipeline.kind.canvas',
    engines: ['tti'],
    schedule: CONCURRENT_STEPS,
    stepKey: 'pipeline.noun.node',
    subtaskKey: null,
  },
  script: {
    icon: 'pen',
    labelKey: 'pipeline.kind.script',
    engines: ['llm'],
    schedule: CONCURRENT_STEPS,
    stepKey: 'pipeline.noun.unit',
    subtaskKey: null,
  },
  lookbookVisual: {
    icon: 'image',
    labelKey: 'pipeline.kind.lookbookVisual',
    engines: ['tti'],
    schedule: CONCURRENT_STEPS_SEQUENTIAL_SUBTASKS,
    stepKey: 'pipeline.noun.entry',
    subtaskKey: 'pipeline.noun.variant',
  },
  lookbookDescription: {
    icon: 'layers',
    labelKey: 'pipeline.kind.lookbookDescription',
    engines: ['llm'],
    schedule: SEQUENTIAL_STEPS,
    stepKey: 'pipeline.noun.batch',
    subtaskKey: null,
  },
  storybookBeats: {
    icon: 'scissors',
    labelKey: 'pipeline.kind.storybookBeats',
    engines: ['llm'],
    schedule: CONCURRENT_STEPS,
    stepKey: 'pipeline.noun.unit',
    subtaskKey: null,
  },
  storybookImages: {
    icon: 'image',
    labelKey: 'pipeline.kind.storybookImages',
    engines: ['tti'],
    schedule: SEQUENTIAL_STEPS_CONCURRENT_SUBTASKS,
    stepKey: 'pipeline.noun.unit',
    subtaskKey: 'pipeline.noun.beat',
  },
  character: {
    icon: 'user',
    labelKey: 'common.character',
    engines: ['tti'],
    schedule: CONCURRENT_STEPS,
    stepKey: FALLBACK_STEP_KEY,
    subtaskKey: null,
  },
};

export const PIPELINE_FEATURES: Pick<PipelineKindMeta, 'icon' | 'labelKey'>[] = [
  { icon: 'lang', labelKey: 'main.bottom.pipelines.translation' },
  { icon: 'graph', labelKey: 'common.analysis' },
  { icon: 'pen', labelKey: 'project.module.scripting' },
  { icon: 'mic', labelKey: 'project.module.audiobook' },
  { icon: 'layers', labelKey: 'project.module.lookbook' },
  { icon: 'image', labelKey: 'project.module.storybook' },
];

const EXPORT_STAGE_KEYS: Record<string, LanguageKey> = {
  prepare: 'pipeline.stage.prepare',
  encode: 'pipeline.stage.encode',
  finish: 'pipeline.stage.finish',
};

export const PIPELINE_RUN_MODE_KEYS: Record<PipelineRunMode, LanguageKey> = {
  sequential: 'pipeline.schedule.sequential',
  concurrent: 'pipeline.schedule.concurrent',
};

export const PIPELINE_RUN_MODE_ICONS: Record<PipelineRunMode, string> = {
  sequential: 'list',
  concurrent: 'columns',
};

export const PIPELINE_FALLBACK_ICON = 'activity';

export const PIPELINE_RESULT_MODULES: Record<string, ProjectModuleId> = {
  script: 'scripting',
  audio: 'audiobook',
  lookbookDescription: 'lookbook',
  lookbookVisual: 'lookbook',
  storybookBeats: 'storybook',
  storybookImages: 'storybook',
  [EXPORTER_KIND]: 'exporter',
};

export const PIPELINE_LOG_KEYS: Record<PipelineLogKind, LanguageKey> = {
  started: 'pipeline.log.started',
  taskStarted: 'pipeline.log.taskStarted',
  taskRunning: 'pipeline.log.taskRunning',
  taskDone: 'pipeline.log.taskDone',
  taskFailed: 'pipeline.log.taskFailed',
  taskCancelled: 'pipeline.log.taskCancelled',
  finished: 'pipeline.log.finished',
};

export const PIPELINE_FINISH_LEVELS: Record<PipelineOutcome, PipelineLogLevel> = {
  queued: 'info',
  running: 'info',
  completed: 'ok',
  review: 'warn',
  failed: 'err',
  cancelled: 'warn',
};

export function isActive(pipeline: PipelineSnapshot): boolean {
  return pipeline.status === 'running' || pipeline.status === 'queued';
}

export function isFinished(pipeline: PipelineSnapshot): boolean {
  return !isActive(pipeline);
}

export function outcomeOf(pipeline: PipelineSnapshot): PipelineOutcome {
  return pipeline.status === 'completed' && pipeline.tasks.some(needsReview)
    ? 'review'
    : pipeline.status;
}

export function startedStamp(pipeline: PipelineSnapshot): string {
  return formatStamp(pipeline.startedAt ?? pipeline.createdAt);
}

export function kindKey(kind: string): LanguageKey | null {
  return PIPELINE_KINDS[kind]?.labelKey ?? null;
}

export function kindIcon(kind: string): string {
  return PIPELINE_KINDS[kind]?.icon ?? PIPELINE_FALLBACK_ICON;
}

function kindSchedule(kind: string): PipelineSchedule {
  return PIPELINE_KINDS[kind]?.schedule ?? CONCURRENT_STEPS;
}

export function hasSubtasks(kind: string): boolean {
  return kindSchedule(kind).subtasks !== null;
}

export function stepNounKey(kind: string): LanguageKey {
  return PIPELINE_KINDS[kind]?.stepKey ?? FALLBACK_STEP_KEY;
}

export function subtaskNounKey(kind: string): LanguageKey | null {
  return PIPELINE_KINDS[kind]?.subtaskKey ?? null;
}

export function scheduleLevelsOf(kind: string): PipelineScheduleLevel[] {
  const schedule = kindSchedule(kind);
  const levels: PipelineScheduleLevel[] = [{ nounKey: stepNounKey(kind), mode: schedule.steps }];
  const subtaskKey = subtaskNounKey(kind);
  if (schedule.subtasks !== null && subtaskKey !== null) {
    levels.push({ nounKey: subtaskKey, mode: schedule.subtasks });
  }
  return levels;
}

export function countsOf(pipelines: PipelineSnapshot[]): PipelineCounts {
  const counts: PipelineCounts = {
    all: pipelines.length,
    queued: 0,
    running: 0,
    completed: 0,
    review: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const pipeline of pipelines) {
    counts[outcomeOf(pipeline)] += 1;
  }
  return counts;
}

export function elapsedMs(pipeline: PipelineSnapshot, now: number): number | null {
  const begin = pipeline.startedAt ?? pipeline.createdAt;
  const span = now - new Date(begin).getTime();
  return Number.isFinite(span) && span >= 0 ? span : null;
}

export function etaMs(pipeline: PipelineSnapshot, now: number): number | null {
  const elapsed = elapsedMs(pipeline, now);
  const fraction = fractionOf(pipeline);
  if (elapsed === null || fraction <= 0 || fraction >= 1) {
    return null;
  }
  return Math.round((elapsed * (1 - fraction)) / fraction);
}

function percentOfTotal(total: number, units: number): number {
  return total > 0 ? (units / total) * 100 : 0;
}

export function barOf(pipeline: PipelineSnapshot): PipelineBar {
  if (pipeline.tasks.length === 0) {
    return {
      completed: percentOfTotal(pipeline.total, pipeline.done),
      review: 0,
      failed: percentOfTotal(pipeline.total, pipeline.failed),
      running: 0,
    };
  }
  return barOfTasks(pipeline.tasks);
}

export function barOfTasks(tasks: PipelineTask[]): PipelineBar {
  const bar: PipelineBar = { completed: 0, review: 0, failed: 0, running: 0 };
  const total = tasks.length;
  for (const task of tasks) {
    if (needsReview(task)) {
      bar.review += percentOfTotal(total, 1);
    } else if (task.status === 'completed') {
      bar.completed += percentOfTotal(total, 1);
    } else if (task.status === 'failed') {
      bar.failed += percentOfTotal(total, 1);
    } else if (task.status === 'running') {
      bar.running += percentOfTotal(total, task.progress / 100);
    }
  }
  return bar;
}

export function percentOf(pipeline: PipelineSnapshot): number {
  return Math.round(fractionOf(pipeline) * 100);
}

function fractionOf(pipeline: PipelineSnapshot): number {
  if (pipeline.total <= 0) {
    return 0;
  }
  if (pipeline.tasks.length === 0) {
    return Math.min(1, (pipeline.done + pipeline.failed) / pipeline.total);
  }
  const bySubtasks = pipeline.tasks.every(isSplitTask);
  let units = 0;
  let weights = 0;
  for (const task of pipeline.tasks) {
    const weight = bySubtasks ? task.subtasks.length : 1;
    units += weight * taskFractionOf(task);
    weights += weight;
  }
  return Math.min(1, units / (bySubtasks ? weights : pipeline.total));
}

function isSplitTask(task: PipelineTask): boolean {
  return task.subtasks.length > 0;
}

function taskFractionOf(task: PipelineTask): number {
  if (task.status === 'completed' || task.status === 'failed') {
    return 1;
  }
  return task.status === 'running' ? task.progress / 100 : 0;
}

export function runningTasks(pipeline: PipelineSnapshot): PipelineTask[] {
  const out: PipelineTask[] = [];
  for (const task of pipeline.tasks) {
    if (task.status === 'running') {
      out.push(task);
    }
  }
  return out;
}

export function queuedCount(pipeline: PipelineSnapshot): number {
  let count = 0;
  for (const task of pipeline.tasks) {
    if (task.status === 'queued') {
      count += 1;
    }
  }
  return count;
}

export function firstError(pipeline: PipelineSnapshot): string {
  for (const task of pipeline.tasks) {
    if (task.status === 'failed' && task.error) {
      return task.error;
    }
  }
  return '';
}

export function matchesFilter(pipeline: PipelineSnapshot, filter: PipelineFilter): boolean {
  return filter === 'all' || outcomeOf(pipeline) === filter;
}

export function matchesQuery(name: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return !needle || name.toLowerCase().includes(needle);
}

export function hasResultView(pipeline: PipelineSnapshot): boolean {
  return pipeline.projectId !== null && PIPELINE_RESULT_MODULES[pipeline.kind] !== undefined;
}

export function durationMs(pipeline: PipelineSpan): number | null {
  if (!pipeline.startedAt || !pipeline.finishedAt) {
    return null;
  }
  const span = new Date(pipeline.finishedAt).getTime() - new Date(pipeline.startedAt).getTime();
  return Number.isFinite(span) && span >= 0 ? span : null;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDuration(ms: number | null): string {
  if (ms === null) {
    return '—';
  }
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ${pad(seconds % 60)}s`;
  }
  return `${Math.floor(minutes / 60)}h ${pad(minutes % 60)}m`;
}

export function durationLabel(pipeline: PipelineSpan): string {
  return formatDuration(durationMs(pipeline));
}

function taskEntries(task: PipelineTask, fallback: string): PipelineLogEntry[] {
  const out: PipelineLogEntry[] = [];
  const started = task.startedAt ?? fallback;
  if (task.startedAt) {
    out.push({ time: started, level: 'info', kind: 'taskStarted', task });
  }
  if (task.status === 'running') {
    out.push({ time: started, level: 'info', kind: 'taskRunning', task });
  }
  const finished = task.finishedAt ?? fallback;
  if (task.status === 'completed') {
    out.push({
      time: finished,
      level: needsReview(task) ? 'warn' : 'ok',
      kind: 'taskDone',
      task,
    });
  }
  if (task.status === 'failed') {
    out.push({ time: finished, level: 'err', kind: 'taskFailed', task });
  }
  if (task.status === 'cancelled') {
    out.push({ time: finished, level: 'warn', kind: 'taskCancelled', task });
  }
  return out;
}

function compareEntries(
  a: { entry: PipelineLogEntry; order: number },
  b: { entry: PipelineLogEntry; order: number },
): number {
  const span = new Date(a.entry.time).getTime() - new Date(b.entry.time).getTime();
  return Number.isFinite(span) && span !== 0 ? span : a.order - b.order;
}

export function logOf(pipeline: PipelineSnapshot): PipelineLogEntry[] {
  const begin = pipeline.startedAt ?? pipeline.createdAt;
  const entries: PipelineLogEntry[] = [{ time: begin, level: 'info', kind: 'started', task: null }];
  for (const task of pipeline.tasks) {
    entries.push(...taskEntries(task, pipeline.finishedAt ?? begin));
  }
  if (isFinished(pipeline)) {
    entries.push({
      time: pipeline.finishedAt ?? begin,
      level: PIPELINE_FINISH_LEVELS[outcomeOf(pipeline)],
      kind: 'finished',
      task: null,
    });
  }
  const ordered = entries.map(withOrder).sort(compareEntries);
  return ordered.map(withoutOrder);
}

function withOrder(
  entry: PipelineLogEntry,
  order: number,
): { entry: PipelineLogEntry; order: number } {
  return { entry, order };
}

function withoutOrder(item: { entry: PipelineLogEntry }): PipelineLogEntry {
  return item.entry;
}

export const PIPELINE_SIDE_LIMITS = { min: 240, max: 480, initial: 300 };

export const PIPELINE_GROUP_KEYS: Record<PipelineGroupId, LanguageKey> = {
  running: 'pipeline.group.active',
  today: 'pipeline.group.today',
  earlier: 'pipeline.group.earlier',
};

const PIPELINE_GROUP_ORDER: PipelineGroupId[] = ['running', 'today', 'earlier'];

export function groupPipelines(pipelines: PipelineSnapshot[], now: number): PipelineGroup[] {
  const buckets: Record<PipelineGroupId, PipelineSnapshot[]> = {
    running: [],
    today: [],
    earlier: [],
  };
  const today = new Date(now).toDateString();
  for (const pipeline of pipelines) {
    buckets[groupOf(pipeline, today)].push(pipeline);
  }
  return PIPELINE_GROUP_ORDER.filter(hasBucket.bind(null, buckets)).map(
    toGroup.bind(null, buckets),
  );
}

function groupOf(pipeline: PipelineSnapshot, today: string): PipelineGroupId {
  if (isActive(pipeline)) {
    return 'running';
  }
  const day = new Date(pipeline.startedAt ?? pipeline.createdAt).toDateString();
  return day === today ? 'today' : 'earlier';
}

function hasBucket(
  buckets: Record<PipelineGroupId, PipelineSnapshot[]>,
  id: PipelineGroupId,
): boolean {
  return buckets[id].length > 0;
}

function toGroup(
  buckets: Record<PipelineGroupId, PipelineSnapshot[]>,
  id: PipelineGroupId,
): PipelineGroup {
  return { id, labelKey: PIPELINE_GROUP_KEYS[id], pipelines: buckets[id] };
}

export function lineRowOf(line: PipelineLogLine, scope: string): PipelineConsoleRow {
  return { key: `l${line.id}`, time: line.time, level: line.level, scope, text: line.text };
}

export function mergeLines(current: PipelineLogLine[], next: PipelineLogLine[]): PipelineLogLine[] {
  const last = current[current.length - 1]?.id ?? 0;
  return [...current, ...next.filter(isAfterLine.bind(null, last))];
}

function isAfterLine(last: number, line: PipelineLogLine): boolean {
  return line.id > last;
}

export function lastLineId(lines: PipelineLogLine[]): number {
  return lines[lines.length - 1]?.id ?? 0;
}

export const PIPELINE_LAYER_KEYS: Record<PipelineCheckLayer, LanguageKey> = {
  code: 'pipeline.check.layer.code',
  llm: 'pipeline.check.layer.llm',
};

export const PIPELINE_CELL_STATES: Record<TaskStatus, PipelineCellState> = {
  queued: 'queued',
  running: 'running',
  completed: 'done',
  failed: 'failed',
  cancelled: 'skipped',
};

export const PIPELINE_CELL_ICONS: Record<PipelineCellState, string> = {
  queued: 'clock',
  running: '',
  verifying: 'eye',
  done: 'check',
  review: 'alert',
  failed: 'x',
  skipped: 'minus',
};

export const PIPELINE_CELL_STATE_KEYS: Record<PipelineCellState, LanguageKey> = {
  queued: 'pipeline.status.queued',
  running: 'pipeline.status.running',
  verifying: 'pipeline.status.verifying',
  done: 'pipeline.status.completed',
  review: 'pipeline.status.review',
  failed: 'pipeline.status.failed',
  skipped: 'pipeline.status.cancelled',
};

export const PIPELINE_LEGEND: PipelineCellState[] = [
  'done',
  'review',
  'running',
  'verifying',
  'queued',
  'failed',
  'skipped',
];

export function kindEngines(kind: string): PipelineEngine[] {
  return PIPELINE_KINDS[kind]?.engines ?? [];
}

export const RERUNNABLE_KINDS: string[] = [
  'script',
  'audio',
  'lookbookDescription',
  'lookbookVisual',
  'storybookBeats',
  'storybookImages',
];

const NARROWED_REQUEST_KINDS: string[] = ['audio'];

const RERUNNABLE_TASKS: TaskStatus[] = ['completed', 'failed', 'cancelled'];

const RETRYABLE_STATUSES: TaskStatus[] = ['failed', 'cancelled'];

const RETRYABLE_STATES: PipelineCellState[] = ['failed', 'skipped', 'review'];

const ACTIVE_STATES: PipelineCellState[] = ['running', 'verifying'];

const PENDING_STATUSES: TaskStatus[] = ['queued', 'running'];

const APP_NOTES: string[] = ['low_score', 'checker_unavailable'];

export function canRerun(pipeline: PipelineSnapshot): boolean {
  return (
    RERUNNABLE_KINDS.includes(pipeline.kind) &&
    !isActive(pipeline) &&
    (!NARROWED_REQUEST_KINDS.includes(pipeline.kind) || requestsOf(pipeline) !== null)
  );
}

export function retryTasksOf(pipeline: PipelineSnapshot, tasks: PipelineTask[]): PipelineTask[] {
  if (!canRerun(pipeline)) {
    return [];
  }
  return hasSubtasks(pipeline.kind) ? tasks.filter(isRetryableStep) : tasks.filter(needsRerun);
}

export function canRerunTask(pipeline: PipelineSnapshot, task: PipelineTask): boolean {
  return canRerun(pipeline) && RERUNNABLE_TASKS.includes(task.status);
}

export function subtaskStatusOf(task: PipelineTask, subtask: PipelineSubtask): TaskStatus {
  return isTerminal(task.status) && PENDING_STATUSES.includes(subtask.status)
    ? 'cancelled'
    : subtask.status;
}

function phaseStateOf(status: TaskStatus, phase: PipelineRunPhase | null): PipelineCellState {
  return status === 'running' && phase === 'verifying' ? 'verifying' : PIPELINE_CELL_STATES[status];
}

export function taskStateOf(task: PipelineTask): PipelineCellState {
  return needsReview(task) ? 'review' : phaseStateOf(task.status, task.phase);
}

export function subtaskStateOf(task: PipelineTask, subtask: PipelineSubtask): PipelineCellState {
  const status = subtaskStatusOf(task, subtask);
  return status === 'completed' && subtask.checks.some(isFailingCheck)
    ? 'review'
    : phaseStateOf(status, subtask.phase);
}

function needsReview(task: PipelineTask): boolean {
  return isCompleted(task) && (task.checks.some(isFailingCheck) || hasReviewSubtask(task));
}

function hasReviewSubtask(task: PipelineTask): boolean {
  return subtaskStatesOf(task).includes('review');
}

function isActiveState(state: PipelineCellState): boolean {
  return ACTIVE_STATES.includes(state);
}

export function phaseKeyOf(task: PipelineTask): LanguageKey | null {
  return taskStateOf(task) === 'verifying' ? PIPELINE_CELL_STATE_KEYS.verifying : null;
}

export function failingMessagesOf(checks: PipelineCheck[]): string[] {
  return checks.filter(isFailingCheck).flatMap(checkIssues).map(issueMessageOf);
}

function issueMessageOf(issue: PipelineIssue): string {
  return issue.message;
}

export function stageKeyOf(kind: string, subtask: PipelineSubtask): LanguageKey | null {
  return kind === EXPORTER_KIND ? (EXPORT_STAGE_KEYS[subtask.id] ?? null) : null;
}

export function subtaskLabelOf(subtask: PipelineSubtask): string {
  return subtask.label || subtask.id;
}

export function retrySubtasksOf(task: PipelineTask): PipelineSubtask[] {
  return task.subtasks.filter(isRetryableSubtask.bind(null, task));
}

function isRetryableSubtask(task: PipelineTask, subtask: PipelineSubtask): boolean {
  return RETRYABLE_STATES.includes(subtaskStateOf(task, subtask));
}

function isRetryableStep(task: PipelineTask): boolean {
  return (
    RETRYABLE_STATUSES.includes(task.status) ||
    retrySubtasksOf(task).length > 0 ||
    task.checks.some(isFailingCheck)
  );
}

function rerunSubtasksOf(kind: string, task: PipelineTask): PipelineSubtask[] {
  const retry = retrySubtasksOf(task);
  if (retry.length > 0) {
    return retry;
  }
  return NARROWED_REQUEST_KINDS.includes(kind) ? task.subtasks : [];
}

function requestsOf(pipeline: PipelineSnapshot): Record<string, unknown> | null {
  const requests = pipeline.params['requests'];
  return requests && typeof requests === 'object' ? (requests as Record<string, unknown>) : null;
}

function needsRerun(task: PipelineTask): boolean {
  return task.status === 'failed' || task.checks.some(isFailingCheck);
}

function isFailingCheck(check: PipelineCheck): boolean {
  return !check.pass;
}

export function commentsOf(task: PipelineTask): PipelineIssue[] {
  return task.checks.flatMap(checkIssues).filter(isComment);
}

function checkIssues(check: PipelineCheck): PipelineIssue[] {
  return check.issues;
}

function isComment(issue: PipelineIssue): boolean {
  return !APP_NOTES.includes(issue.code);
}

export function rerunRequestOf(
  pipeline: PipelineSnapshot,
  tasks: PipelineTask[],
): PipelineStartRequest {
  return {
    kind: pipeline.kind,
    projectId: pipeline.projectId ?? undefined,
    novelId: pipeline.projectId === null ? (pipeline.novelId ?? undefined) : undefined,
    target: pipeline.target,
    params: rerunParamsOf(pipeline, tasks),
    tasks: tasks.map(toTaskRequest.bind(null, pipeline.kind)),
  };
}

function rerunParamsOf(pipeline: PipelineSnapshot, tasks: PipelineTask[]): Record<string, unknown> {
  if (NARROWED_REQUEST_KINDS.includes(pipeline.kind)) {
    return { ...pipeline.params, requests: narrowedRequestsOf(pipeline, tasks) };
  }
  return { ...pipeline.params, revise: reviseOf(tasks) };
}

function reviseOf(
  tasks: PipelineTask[],
): Record<string, { session: string; feedback: PipelineIssue[] }> {
  const revise: Record<string, { session: string; feedback: PipelineIssue[] }> = {};
  for (const task of tasks) {
    revise[task.chapterId] = { session: task.session, feedback: commentsOf(task) };
  }
  return revise;
}

function narrowedRequestsOf(
  pipeline: PipelineSnapshot,
  tasks: PipelineTask[],
): Record<string, unknown> {
  const all = requestsOf(pipeline) ?? {};
  const picked: Record<string, unknown> = {};
  for (const id of tasks.flatMap(requestIdsOf.bind(null, pipeline.kind))) {
    if (all[id] !== undefined) {
      picked[id] = all[id];
    }
  }
  return picked;
}

function requestIdsOf(kind: string, task: PipelineTask): string[] {
  const ids = rerunSubtasksOf(kind, task).map(subtaskIdOf);
  return ids.length === 0 && task.segmentId !== null ? [task.segmentId] : ids;
}

function subtaskIdOf(subtask: PipelineSubtask): string {
  return subtask.id;
}

function toSubtaskRequest(subtask: PipelineSubtask): SubtaskRequest {
  return subtask.label ? { id: subtask.id, label: subtask.label } : { id: subtask.id };
}

function toTaskRequest(kind: string, task: PipelineTask): TaskRequest {
  const request: TaskRequest = { chapterId: task.chapterId, label: task.label };
  if (task.segmentId !== null) {
    request.segmentId = task.segmentId;
  }
  const subtasks = rerunSubtasksOf(kind, task);
  if (subtasks.length > 0) {
    request.subtasks = subtasks.map(toSubtaskRequest);
  }
  return request;
}

export function tallyOf(pipeline: PipelineSnapshot): PipelineTally {
  if (pipeline.tasks.length === 0) {
    return {
      done: pipeline.done,
      review: 0,
      failed: pipeline.failed,
      running: 0,
      total: pipeline.total,
    };
  }
  return tallyOfStates(pipeline.tasks.map(taskStateOf));
}

export function stepSubtaskTally(task: PipelineTask): PipelineTally {
  return tallyOfStates(subtaskStatesOf(task));
}

export function subtaskTallyOf(pipeline: PipelineSnapshot): PipelineTally | null {
  if (!hasSubtasks(pipeline.kind)) {
    return null;
  }
  const tally = tallyOfStates(pipeline.tasks.flatMap(subtaskStatesOf));
  return tally.total > 0 ? tally : null;
}

function subtaskStatesOf(task: PipelineTask): PipelineCellState[] {
  return task.subtasks.map(subtaskStateOf.bind(null, task));
}

function tallyOfStates(states: PipelineCellState[]): PipelineTally {
  const tally: PipelineTally = { done: 0, review: 0, failed: 0, running: 0, total: states.length };
  for (const state of states) {
    if (state === 'done') {
      tally.done += 1;
    } else if (state === 'review') {
      tally.review += 1;
    } else if (state === 'failed') {
      tally.failed += 1;
    } else if (isActiveState(state)) {
      tally.running += 1;
    }
  }
  return tally;
}

export function chapterIdsOf(pipeline: PipelineSnapshot): string[] {
  const ids: string[] = [];
  for (const task of pipeline.tasks) {
    if (!ids.includes(task.chapterId)) {
      ids.push(task.chapterId);
    }
  }
  return ids;
}

function isTerminal(status: TaskStatus): boolean {
  return !PENDING_STATUSES.includes(status);
}

export function isCompleted(task: PipelineTask): boolean {
  return task.status === 'completed';
}

export function compareFinishedNewestFirst(left: PipelineTask, right: PipelineTask): number {
  return (right.finishedAt ?? '').localeCompare(left.finishedAt ?? '');
}

export const PIPELINE_STATUS_DOTS: Record<PipelineOutcome, string> = {
  queued: 'dot-info',
  running: 'dot-running',
  completed: 'dot-success',
  review: 'dot-warning',
  failed: 'dot-danger',
  cancelled: '',
};

export function timeLabel(pipeline: PipelineSnapshot, now: number): string {
  if (isActive(pipeline)) {
    return formatDuration(elapsedMs(pipeline, now));
  }
  return `${startedStamp(pipeline)} · ${durationLabel(pipeline)}`;
}

export function recentPipelines(pipelines: PipelineSnapshot[], limit: number): PipelineSnapshot[] {
  return pipelines.filter(isFinished).sort(comparePipelinesNewestFirst).slice(0, limit);
}

export function successRate(counts: PipelineCounts): number {
  const succeeded = counts.completed + counts.review;
  const finished = succeeded + counts.failed;
  return finished > 0 ? Math.round((succeeded / finished) * 100) : 0;
}

function kindStatOf(pipelines: PipelineSnapshot[], kind: string): PipelineKindStat {
  const runs = pipelines.filter(isOfKind.bind(null, kind));
  const counts = countsOf(runs);
  const meta = PIPELINE_KINDS[kind];
  return {
    kind,
    icon: meta.icon,
    labelKey: meta.labelKey,
    total: runs.length,
    bar: {
      completed: percentOfTotal(runs.length, counts.completed),
      review: percentOfTotal(runs.length, counts.review),
      failed: percentOfTotal(runs.length, counts.failed),
      running: percentOfTotal(runs.length, counts.running + counts.queued),
    },
  };
}

function isOfKind(kind: string, pipeline: PipelineSnapshot): boolean {
  return pipeline.kind === kind;
}

function compareKindStats(a: PipelineKindStat, b: PipelineKindStat): number {
  return b.total - a.total;
}

export function kindStatsOf(pipelines: PipelineSnapshot[]): PipelineKindStat[] {
  return Object.keys(PIPELINE_KINDS).map(kindStatOf.bind(null, pipelines)).sort(compareKindStats);
}
