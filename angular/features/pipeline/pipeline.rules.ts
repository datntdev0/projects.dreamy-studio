import { PipelineSnapshot, PipelineStatus, PipelineTask } from '@services/models/pipeline.models';
import { comparePipelinesNewestFirst } from '@services/models/pipeline.models';
import { PipelineLogLine } from '@services/models/pipeline.models';
import { PipelineCheck, PipelineCheckLayer } from '@services/models/pipeline.models';
import { PipelineIssue, PipelineStartRequest, TaskRequest } from '@services/models/pipeline.models';
import { TaskStatus } from '@services/models/pipeline.models';
import { ProjectModuleId } from '@services/models/project.models';
import { LanguageKey } from '@shared/language/language.models';
import { formatStamp } from '@shared/utils/format';

import { PipelineBar, PipelineCounts, PipelineFilter, PipelineKindMeta } from './pipeline.models';
import { PipelineLogEntry, PipelineLogKind, PipelineLogLevel } from './pipeline.models';
import { PipelineSpan, PipelineTally, PipelineTaskGroup } from './pipeline.models';
import { PipelineConsoleRow, PipelineGroup, PipelineGroupId } from './pipeline.models';
import { PipelineCellState, PipelineEngine, PipelineKindStat } from './pipeline.models';

export const PIPELINE_FILTERS: PipelineFilter[] = [
  'all',
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
];

export const PIPELINE_FILTER_KEYS: Record<PipelineFilter, LanguageKey> = {
  all: 'common.allStatuses',
  queued: 'pipeline.status.queued',
  running: 'pipeline.status.running',
  completed: 'pipeline.status.completed',
  failed: 'pipeline.status.failed',
  cancelled: 'pipeline.status.cancelled',
};

export const PIPELINE_STATUS_KEYS: Record<PipelineStatus, LanguageKey> = {
  queued: 'pipeline.status.queued',
  running: 'pipeline.status.running',
  completed: 'pipeline.status.completed',
  failed: 'pipeline.status.failed',
  cancelled: 'pipeline.status.cancelled',
};

export const PIPELINE_STATUS_BADGES: Record<PipelineStatus, string> = {
  queued: 'badge-info',
  running: 'badge-running',
  completed: 'badge-success',
  failed: 'badge-danger',
  cancelled: 'badge-warning',
};

export const PIPELINE_KINDS: Record<string, PipelineKindMeta> = {
  translation: { icon: 'lang', labelKey: 'common.translate', engines: ['llm'] },
  analysis: { icon: 'graph', labelKey: 'common.analysis', engines: ['llm'] },
  audio: { icon: 'mic', labelKey: 'pipeline.kind.audio', engines: ['tts'] },
  render: { icon: 'film', labelKey: 'pipeline.kind.render', engines: ['code'] },
  canvas: { icon: 'nodes', labelKey: 'pipeline.kind.canvas', engines: ['tti'] },
  script: { icon: 'pen', labelKey: 'pipeline.kind.script', engines: ['llm'] },
  lookbookVisual: { icon: 'image', labelKey: 'pipeline.kind.lookbookVisual', engines: ['tti'] },
  lookbookDescription: {
    icon: 'layers',
    labelKey: 'pipeline.kind.lookbookDescription',
    engines: ['llm'],
  },
  storybookBeats: { icon: 'scissors', labelKey: 'pipeline.kind.storybookBeats', engines: ['llm'] },
  storybookImages: { icon: 'image', labelKey: 'pipeline.kind.storybookImages', engines: ['tti'] },
  character: { icon: 'user', labelKey: 'common.character', engines: ['tti'] },
};

export const PIPELINE_FALLBACK_ICON = 'activity';

export const PIPELINE_RESULT_MODULES: Record<string, ProjectModuleId> = {
  script: 'scripting',
  audio: 'audiobook',
  lookbookDescription: 'lookbook',
  lookbookVisual: 'lookbook',
  storybookBeats: 'storybook',
  storybookImages: 'storybook',
};

export const GROUPED_KINDS: string[] = ['audio'];

export const PIPELINE_LOG_KEYS: Record<PipelineLogKind, LanguageKey> = {
  started: 'pipeline.log.started',
  taskStarted: 'pipeline.log.taskStarted',
  taskRunning: 'pipeline.log.taskRunning',
  taskDone: 'pipeline.log.taskDone',
  taskFailed: 'pipeline.log.taskFailed',
  taskCancelled: 'pipeline.log.taskCancelled',
  finished: 'pipeline.log.finished',
};

export const PIPELINE_FINISH_LEVELS: Record<PipelineStatus, PipelineLogLevel> = {
  queued: 'info',
  running: 'info',
  completed: 'ok',
  failed: 'err',
  cancelled: 'warn',
};

export function isActive(pipeline: PipelineSnapshot): boolean {
  return pipeline.status === 'running' || pipeline.status === 'queued';
}

export function isFinished(pipeline: PipelineSnapshot): boolean {
  return !isActive(pipeline);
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

export function countsOf(pipelines: PipelineSnapshot[]): PipelineCounts {
  const counts: PipelineCounts = {
    all: pipelines.length,
    queued: 0,
    running: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const pipeline of pipelines) {
    counts[pipeline.status] += 1;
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
  const percent = percentOf(pipeline);
  if (elapsed === null || percent <= 0 || percent >= 100) {
    return null;
  }
  return Math.round((elapsed / percent) * (100 - percent));
}

function percentOfTotal(total: number, units: number): number {
  return total > 0 ? (units / total) * 100 : 0;
}

export function barOf(pipeline: PipelineSnapshot): PipelineBar {
  if (pipeline.tasks.length === 0) {
    return {
      completed: percentOfTotal(pipeline.total, pipeline.done),
      failed: percentOfTotal(pipeline.total, pipeline.failed),
      running: 0,
    };
  }
  return barOfTasks(pipeline.tasks);
}

export function barOfTasks(tasks: PipelineTask[]): PipelineBar {
  const bar: PipelineBar = { completed: 0, failed: 0, running: 0 };
  const total = tasks.length;
  for (const task of tasks) {
    if (task.status === 'completed') {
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
  if (pipeline.total <= 0) {
    return 0;
  }
  let units = 0;
  for (const task of pipeline.tasks) {
    if (task.status === 'completed' || task.status === 'failed') {
      units += 100;
    }
    if (task.status === 'running') {
      units += task.progress;
    }
  }
  if (pipeline.tasks.length === 0) {
    units = (pipeline.done + pipeline.failed) * 100;
  }
  return Math.min(100, Math.round(units / pipeline.total));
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

export function matchesFilter(status: PipelineStatus, filter: PipelineFilter): boolean {
  return filter === 'all' || status === filter;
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
    out.push({ time: finished, level: 'ok', kind: 'taskDone', task });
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
      level: PIPELINE_FINISH_LEVELS[pipeline.status],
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

export const PIPELINE_STEP_STATES: Record<PipelineStatus, PipelineCellState> = {
  queued: 'queued',
  running: 'running',
  completed: 'done',
  failed: 'failed',
  cancelled: 'skipped',
};

export const PIPELINE_CELL_ICONS: Record<PipelineCellState, string> = {
  queued: 'clock',
  running: '',
  done: 'check',
  failed: 'x',
  skipped: 'minus',
};

export const PIPELINE_LEGEND: TaskStatus[] = [
  'completed',
  'running',
  'queued',
  'failed',
  'cancelled',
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

const RERUNNABLE_TASKS: TaskStatus[] = ['completed', 'failed', 'cancelled'];

const RETRYABLE_SEGMENTS: TaskStatus[] = ['failed', 'cancelled'];

const APP_NOTES: string[] = ['low_score', 'checker_unavailable'];

export function canRerun(pipeline: PipelineSnapshot): boolean {
  return (
    RERUNNABLE_KINDS.includes(pipeline.kind) &&
    !isActive(pipeline) &&
    (!isGrouped(pipeline.kind) || requestsOf(pipeline) !== null)
  );
}

export function retryTasksOf(pipeline: PipelineSnapshot, tasks: PipelineTask[]): PipelineTask[] {
  if (!canRerun(pipeline)) {
    return [];
  }
  return isGrouped(pipeline.kind) ? tasks.filter(isRetryableSegment) : tasks.filter(needsRerun);
}

function isRetryableSegment(task: PipelineTask): boolean {
  return RETRYABLE_SEGMENTS.includes(task.status);
}

function requestsOf(pipeline: PipelineSnapshot): Record<string, unknown> | null {
  const requests = pipeline.params['requests'];
  return requests && typeof requests === 'object' ? (requests as Record<string, unknown>) : null;
}

export function canRerunTask(pipeline: PipelineSnapshot, task: PipelineTask): boolean {
  return canRerun(pipeline) && RERUNNABLE_TASKS.includes(task.status);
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
    params: isGrouped(pipeline.kind)
      ? { ...pipeline.params, requests: segmentRequestsOf(pipeline, tasks) }
      : { ...pipeline.params, revise: reviseOf(tasks) },
    tasks: tasks.map(toTaskRequest),
  };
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

function segmentRequestsOf(
  pipeline: PipelineSnapshot,
  tasks: PipelineTask[],
): Record<string, unknown> {
  const all = requestsOf(pipeline) ?? {};
  const picked: Record<string, unknown> = {};
  for (const task of tasks) {
    if (task.segmentId !== null && all[task.segmentId] !== undefined) {
      picked[task.segmentId] = all[task.segmentId];
    }
  }
  return picked;
}

function toTaskRequest(task: PipelineTask): TaskRequest {
  return task.segmentId === null
    ? { chapterId: task.chapterId, label: task.label }
    : { chapterId: task.chapterId, segmentId: task.segmentId, label: task.label };
}

export function tallyOf(pipeline: PipelineSnapshot): PipelineTally {
  const tasks = pipeline.tasks;
  if (tasks.length === 0) {
    return { done: pipeline.done, failed: pipeline.failed, total: pipeline.total };
  }
  return {
    done: countStatus(tasks, 'completed'),
    failed: countStatus(tasks, 'failed'),
    total: tasks.length,
  };
}

export function isGrouped(kind: string): boolean {
  return GROUPED_KINDS.includes(kind);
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

export function taskGroupsOf(pipeline: PipelineSnapshot): PipelineTaskGroup[] {
  const buckets = new Map<string, PipelineTask[]>();
  for (const task of pipeline.tasks) {
    const bucket = buckets.get(task.chapterId) ?? [];
    bucket.push(task);
    buckets.set(task.chapterId, bucket);
  }
  return [...buckets.entries()].map(toTaskGroup);
}

function toTaskGroup([chapterId, tasks]: [string, PipelineTask[]]): PipelineTaskGroup {
  const group: PipelineTaskGroup = {
    chapterId,
    tasks,
    status: 'queued',
    total: tasks.length,
    done: countStatus(tasks, 'completed'),
    failed: countStatus(tasks, 'failed'),
    running: countStatus(tasks, 'running'),
    startedAt: earliest(tasks.map(startedAtOf)),
    finishedAt: null,
    savedAt: latest(tasks.filter(isCompleted).map(finishedAtOf)),
  };
  group.status = groupStatusOf(group, countStatus(tasks, 'queued'));
  group.finishedAt = isTerminal(group.status) ? latest(tasks.map(finishedAtOf)) : null;
  return group;
}

function groupStatusOf(group: PipelineTaskGroup, queued: number): TaskStatus {
  if (group.running > 0 || (queued > 0 && group.done + group.failed > 0)) {
    return 'running';
  }
  if (queued > 0) {
    return 'queued';
  }
  if (group.failed > 0) {
    return 'failed';
  }
  return group.done === group.total ? 'completed' : 'cancelled';
}

function isTerminal(status: TaskStatus): boolean {
  return status !== 'queued' && status !== 'running';
}

function isCompleted(task: PipelineTask): boolean {
  return task.status === 'completed';
}

function countStatus(tasks: PipelineTask[], status: TaskStatus): number {
  let count = 0;
  for (const task of tasks) {
    if (task.status === status) {
      count += 1;
    }
  }
  return count;
}

function startedAtOf(task: PipelineTask): string | null {
  return task.startedAt;
}

function finishedAtOf(task: PipelineTask): string | null {
  return task.finishedAt;
}

function earliest(stamps: (string | null)[]): string | null {
  const known = stamps.filter(isStamp).sort();
  return known[0] ?? null;
}

function latest(stamps: (string | null)[]): string | null {
  const known = stamps.filter(isStamp).sort();
  return known[known.length - 1] ?? null;
}

function isStamp(stamp: string | null): stamp is string {
  return !!stamp;
}

export const PIPELINE_STATUS_DOTS: Record<PipelineStatus, string> = {
  queued: 'dot-info',
  running: 'dot-running',
  completed: 'dot-success',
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
  const finished = counts.completed + counts.failed;
  return finished > 0 ? Math.round((counts.completed / finished) * 100) : 0;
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
