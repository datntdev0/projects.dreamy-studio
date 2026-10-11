import { audiobookProgress } from '@features/production/audiobook/audiobook.rules';
import { emptyUnitAudio, estimateDuration } from '@features/production/audiobook/audiobook.rules';
import { stampNow } from '@features/production/audiobook/audiobook.rules';
import { Audiobook, AudiobookConfig, AudioRecord } from '@services/models/audiobook.models';
import { SegmentRequest, UnitAudio } from '@services/models/audiobook.models';
import { PipelineEvent, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { PipelineSubtask, SubtaskRequest, TaskRequest } from '@services/models/pipeline.models';
import { ProjectModuleState } from '@services/models/project.models';
import { findBlock, findUnit } from '@services/models/scripting.models';
import { silenceWav } from '@shared/audio/wav';

import { audiobookEnvOf, audiobookVoices, seedAudiobooks } from './audiobook.fixtures';
import { projectModuleStatesFor } from './project-management.fixtures';
import { IpcHandlers } from './screen.mocks';
import { ScriptingState } from './scripting.mocks';

const GENERATE_DELAY_MS = 350;
const MIN_PREVIEW_SECONDS = 2;
const FIRST_PIPELINE_ID = 900;
const AUDIO_KIND = 'audio';

interface EventSink {
  emit?: (event: PipelineEvent) => void;
  onmessage?: (event: PipelineEvent) => void;
}

interface AudioPipeline {
  snapshot: PipelineSnapshot;
  sink: EventSink;
  requests: Record<string, SegmentRequest>;
  cancelled: boolean;
}

interface AudiobookState {
  books: Record<number, Audiobook>;
  pipelines: Map<number, AudioPipeline>;
  nextPipeline: number;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function numberArg(args: Record<string, unknown>, key: string): number {
  return Number(args[key]);
}

function bookOf(state: AudiobookState, args: Record<string, unknown>): Audiobook {
  const book = state.books[numberArg(args, 'projectId')];
  if (!book) {
    throw { code: 'not_found', detail: 'This project has no audiobook yet.' };
  }
  return book;
}

function unitOf(book: Audiobook, unitId: string): UnitAudio {
  return book.units[unitId] ?? emptyUnitAudio();
}

function saveConfig(state: AudiobookState, args: Record<string, unknown>): void {
  const projectId = numberArg(args, 'projectId');
  const config = clone(args['config'] as AudiobookConfig);
  state.books[projectId] = {
    ...(state.books[projectId] ?? { units: {} }),
    ...config,
  };
}

function getUnit(state: AudiobookState, args: Record<string, unknown>): UnitAudio {
  const book = state.books[numberArg(args, 'projectId')];
  return clone(book ? unitOf(book, String(args['unitId'])) : emptyUnitAudio());
}

function recordOf(request: SegmentRequest): AudioRecord {
  return {
    text: request.text,
    speaker: request.speaker,
    voice: request.voice,
    speed: request.speed,
    paren: request.paren,
    dur: estimateDuration(request.text, request.speed),
    at: stampNow(),
  };
}

function writeSegment(
  state: AudiobookState,
  scripting: ScriptingState,
  args: Record<string, unknown>,
  request: SegmentRequest,
): AudioRecord {
  const book = bookOf(state, args);
  const script = scripting.scripts[numberArg(args, 'projectId')];
  const unit = script ? findUnit(script, String(args['unitId'])) : undefined;
  if (!unit || !findBlock(unit, String(args['blockId']))) {
    throw { code: 'not_found', detail: 'The segment no longer exists.' };
  }
  const record = recordOf(request);
  const audio = unitOf(book, unit.id);
  book.units[unit.id] = { ...audio, audio: { ...audio.audio, [String(args['blockId'])]: record } };
  return clone(record);
}

async function generateSegment(
  state: AudiobookState,
  scripting: ScriptingState,
  args: Record<string, unknown>,
): Promise<AudioRecord> {
  await pause(GENERATE_DELAY_MS);
  return writeSegment(state, scripting, args, args['request'] as SegmentRequest);
}

function segmentAudio(state: AudiobookState, args: Record<string, unknown>): ArrayBuffer {
  const record = unitOf(bookOf(state, args), String(args['unitId'])).audio[String(args['blockId'])];
  if (!record) {
    throw { code: 'not_found', detail: 'The segment has no audio yet.' };
  }
  return silenceWav(record.dur);
}

function previewVoice(args: Record<string, unknown>): ArrayBuffer {
  const seconds = estimateDuration(String(args['text']), Number(args['speed']));
  return silenceWav(Math.max(MIN_PREVIEW_SECONDS, seconds));
}

function emit(pipeline: AudioPipeline, event: PipelineEvent): void {
  const send = pipeline.sink.emit ?? pipeline.sink.onmessage;
  send?.(clone(event));
}

function emitTask(pipeline: AudioPipeline, task: PipelineTask): void {
  const tasks = pipeline.snapshot.tasks;
  pipeline.snapshot.done = tasks.filter((item) => item.status === 'completed').length;
  pipeline.snapshot.failed = tasks.filter((item) => item.status === 'failed').length;
  emit(pipeline, { type: 'task', pipelineId: pipeline.snapshot.id, task });
}

function subtaskOf(request: SubtaskRequest): PipelineSubtask {
  return {
    id: request.id,
    label: request.label ?? request.id,
    status: 'queued',
    phase: null,
    error: '',
    checks: [],
    attempts: 0,
    startedAt: null,
    finishedAt: null,
  };
}

function taskOf(request: TaskRequest, index: number): PipelineTask {
  return {
    id: index + 1,
    chapterId: request.chapterId,
    passage: null,
    segmentId: null,
    label: request.label ?? request.chapterId,
    status: 'queued',
    phase: null,
    progress: 0,
    error: '',
    result: '',
    checks: [],
    attempts: 0,
    session: '',
    startedAt: null,
    finishedAt: null,
    subtasks: (request.subtasks ?? []).map(subtaskOf),
  };
}

function settleSubtask(
  state: AudiobookState,
  scripting: ScriptingState,
  pipeline: AudioPipeline,
  task: PipelineTask,
  subtask: PipelineSubtask,
): void {
  const args = {
    projectId: pipeline.snapshot.projectId,
    unitId: task.chapterId,
    blockId: subtask.id,
  };
  try {
    writeSegment(state, scripting, args, pipeline.requests[subtask.id]);
    subtask.status = 'completed';
  } catch (cause) {
    subtask.status = 'failed';
    subtask.error = (cause as { detail?: string }).detail ?? String(cause);
  }
  subtask.finishedAt = stampNow();
}

function progressPercent(task: PipelineTask): number {
  const settled = task.subtasks.filter((subtask) => subtask.status !== 'queued').length;
  return task.subtasks.length === 0 ? 100 : Math.round((settled * 100) / task.subtasks.length);
}

async function runSubtask(
  state: AudiobookState,
  scripting: ScriptingState,
  pipeline: AudioPipeline,
  task: PipelineTask,
  subtask: PipelineSubtask,
): Promise<void> {
  subtask.status = 'running';
  subtask.startedAt = stampNow();
  emitTask(pipeline, task);
  await pause(GENERATE_DELAY_MS);
  if (!pipeline.cancelled) {
    settleSubtask(state, scripting, pipeline, task, subtask);
    task.progress = progressPercent(task);
    emitTask(pipeline, task);
  }
}

function finishTask(task: PipelineTask): void {
  const failed = task.subtasks.find((subtask) => subtask.status === 'failed');
  task.status = failed ? 'failed' : 'completed';
  task.error = failed ? failed.error : '';
  task.progress = 100;
  task.finishedAt = stampNow();
}

async function runTask(
  state: AudiobookState,
  scripting: ScriptingState,
  pipeline: AudioPipeline,
  task: PipelineTask,
): Promise<void> {
  task.status = 'running';
  task.startedAt = stampNow();
  emitTask(pipeline, task);
  for (const subtask of task.subtasks) {
    if (pipeline.cancelled) {
      return;
    }
    await runSubtask(state, scripting, pipeline, task, subtask);
  }
  if (!pipeline.cancelled) {
    finishTask(task);
    emitTask(pipeline, task);
  }
}

function cancelSubtasks(task: PipelineTask): void {
  for (const subtask of task.subtasks) {
    if (subtask.status === 'queued' || subtask.status === 'running') {
      subtask.status = 'cancelled';
      subtask.finishedAt = stampNow();
    }
  }
}

function cancelRest(pipeline: AudioPipeline): void {
  for (const task of pipeline.snapshot.tasks) {
    if (task.status === 'queued' || task.status === 'running') {
      cancelSubtasks(task);
      task.status = 'cancelled';
      task.finishedAt = stampNow();
      emitTask(pipeline, task);
    }
  }
}

async function runPipeline(
  state: AudiobookState,
  scripting: ScriptingState,
  pipeline: AudioPipeline,
): Promise<void> {
  pipeline.snapshot.startedAt = stampNow();
  emit(pipeline, { type: 'started', pipeline: pipeline.snapshot });
  for (const task of pipeline.snapshot.tasks) {
    if (pipeline.cancelled) {
      break;
    }
    await runTask(state, scripting, pipeline, task);
  }
  cancelRest(pipeline);
  const snapshot = pipeline.snapshot;
  snapshot.status = pipeline.cancelled ? 'cancelled' : snapshot.failed > 0 ? 'failed' : 'completed';
  snapshot.finishedAt = stampNow();
  state.pipelines.delete(snapshot.id);
  emit(pipeline, { type: 'finished', pipeline: snapshot });
}

function startAudio(
  state: AudiobookState,
  scripting: ScriptingState,
  args: Record<string, unknown>,
): PipelineSnapshot {
  const requests = args['tasks'] as TaskRequest[];
  const params = args['params'] as { requests: Record<string, SegmentRequest> };
  const snapshot: PipelineSnapshot = {
    id: state.nextPipeline,
    novelId: null,
    projectId: numberArg(args, 'projectId'),
    kind: AUDIO_KIND,
    target: '',
    status: 'running',
    total: requests.length,
    done: 0,
    failed: 0,
    createdAt: stampNow(),
    startedAt: null,
    finishedAt: null,
    params: clone(params),
    tasks: requests.map(taskOf),
  };
  state.nextPipeline += 1;
  const pipeline: AudioPipeline = {
    snapshot,
    sink: args['onEvent'] as EventSink,
    requests: clone(params.requests),
    cancelled: false,
  };
  state.pipelines.set(snapshot.id, pipeline);
  setTimeout(() => void runPipeline(state, scripting, pipeline), 0);
  return clone(snapshot);
}

function cancelAudio(state: AudiobookState, args: Record<string, unknown>): boolean | null {
  const pipeline = state.pipelines.get(numberArg(args, 'pipelineId'));
  if (!pipeline) {
    return null;
  }
  pipeline.cancelled = true;
  return true;
}

function progressOf(
  state: AudiobookState,
  scripting: ScriptingState,
  projectId: number,
): ProjectModuleState | null {
  const book = state.books[projectId];
  const script = scripting.scripts[projectId];
  return book && script ? audiobookProgress(audiobookEnvOf(script, book), script) : null;
}

function modulesOf(
  state: AudiobookState,
  scripting: ScriptingState,
  base: IpcHandlers['project_modules'],
  args: Record<string, unknown>,
): ProjectModuleState[] {
  const rows = (base ? base(args) : projectModuleStatesFor(numberArg(args, 'projectId'))) as
    ProjectModuleState[] | undefined;
  const progress = progressOf(state, scripting, numberArg(args, 'projectId'));
  return (rows ?? []).map((row) => (row.id === 'audiobook' && progress ? { ...progress } : row));
}

function fallbackOf(
  fallback: IpcHandlers,
  command: string,
  args: Record<string, unknown>,
): unknown {
  const handler = fallback[command];
  return handler ? handler(args) : undefined;
}

export function audiobookHandlers(
  scripting: ScriptingState,
  base: IpcHandlers['project_modules'],
  fallback: IpcHandlers = {},
): IpcHandlers {
  const state: AudiobookState = {
    books: seedAudiobooks(clone(scripting.scripts)),
    pipelines: new Map(),
    nextPipeline: FIRST_PIPELINE_ID,
  };
  return {
    production_audiobook_get: (args) => {
      const book = state.books[numberArg(args, 'projectId')];
      return book ? clone(book) : null;
    },
    production_audiobook_unit_get: (args) => getUnit(state, args),
    production_audiobook_config_save: (args) => saveConfig(state, args),
    production_audiobook_segment_generate: (args) => generateSegment(state, scripting, args),
    production_audiobook_segment_audio: (args) => segmentAudio(state, args),
    production_audiobook_voice_preview: previewVoice,
    pipeline_start: (args) =>
      args['kind'] === AUDIO_KIND
        ? startAudio(state, scripting, args)
        : fallbackOf(fallback, 'pipeline_start', args),
    pipeline_cancel: (args) =>
      cancelAudio(state, args) ?? fallbackOf(fallback, 'pipeline_cancel', args),
    project_modules: (args) => modulesOf(state, scripting, base, args),
    library_voice_list: audiobookVoices,
  };
}
