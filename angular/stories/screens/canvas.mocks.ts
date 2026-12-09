import { stampNow } from '@features/production/audiobook/audiobook.rules';
import { CanvasDocument, CanvasGraph, CanvasNode } from '@features/production/canvas/canvas.models';
import {
  CanvasNodeOutput,
  CanvasResult,
  CanvasRunParams,
} from '@features/production/canvas/canvas.models';
import { CanvasView } from '@features/production/canvas/canvas.models';
import { CANVAS_KIND } from '@features/production/canvas/canvas.run';
import { fromDocument, toDocument } from '@features/production/canvas/canvas.storage';
import { PipelineEvent, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { TaskRequest } from '@services/models/pipeline.models';

import { CANVAS_DEMO_PROJECT, canvasDuration, canvasGraphFor } from './canvas.fixtures';
import { canvasHistory, canvasOutputOf, canvasResultOf, CanvasRunGraph } from './canvas.fixtures';
import { CanvasVariant } from './canvas.fixtures';
import { libraryAssetHandlers } from './library-management.mocks';
import { IpcHandlers } from './screen.mocks';

const TICK_MS = 100;
const START_DELAY_MS = 120;
const FIRST_PIPELINE_ID = 9100;
const PERCENT = 100;

interface EventSink {
  emit?: (event: PipelineEvent) => void;
  onmessage?: (event: PipelineEvent) => void;
}

interface CanvasPipeline {
  snapshot: PipelineSnapshot;
  graph: CanvasRunGraph;
  sink: EventSink;
  cancelled: boolean;
}

interface CanvasBook {
  graph: CanvasGraph;
  view: CanvasView | null;
  results: Map<string, CanvasResult | null>;
  history: PipelineSnapshot[];
}

interface CanvasMockState {
  variant: CanvasVariant;
  books: Map<number, CanvasBook>;
  pipelines: Map<number, CanvasPipeline>;
  nextPipeline: number;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function projectIdOf(args: Record<string, unknown>): number {
  return Number(args['projectId']);
}

function bookOf(state: CanvasMockState, projectId: number): CanvasBook {
  const existing = state.books.get(projectId);
  if (existing) {
    return existing;
  }
  const graph = canvasGraphFor(state.variant);
  const created: CanvasBook = {
    graph,
    view: null,
    results: new Map(graph.nodes.map((node) => [node.id, node.result])),
    history: projectId === CANVAS_DEMO_PROJECT ? canvasHistory(projectId) : [],
  };
  state.books.set(projectId, created);
  return created;
}

function getCanvas(state: CanvasMockState, args: Record<string, unknown>): CanvasDocument {
  const book = bookOf(state, projectIdOf(args));
  return clone(toDocument(book.graph, book.view));
}

function saveCanvas(state: CanvasMockState, args: Record<string, unknown>): void {
  const book = bookOf(state, projectIdOf(args));
  const restored = fromDocument(clone(args['graph'] as CanvasDocument));
  book.graph = restored.graph;
  book.view = restored.view;
}

function nodeResult(
  state: CanvasMockState,
  args: Record<string, unknown>,
): CanvasNodeOutput | null {
  const book = bookOf(state, projectIdOf(args));
  return clone(canvasOutputOf(book.results.get(String(args['nodeId']))));
}

function emit(pipeline: CanvasPipeline, event: PipelineEvent): void {
  const send = pipeline.sink.emit ?? pipeline.sink.onmessage;
  send?.(clone(event));
}

function emitTask(pipeline: CanvasPipeline, task: PipelineTask): void {
  const tasks = pipeline.snapshot.tasks;
  pipeline.snapshot.done = tasks.filter((item) => item.status === 'completed').length;
  pipeline.snapshot.failed = tasks.filter((item) => item.status === 'failed').length;
  emit(pipeline, { type: 'task', pipelineId: pipeline.snapshot.id, task });
}

function taskOf(request: TaskRequest, index: number): PipelineTask {
  return {
    id: index + 1,
    chapterId: request.chapterId,
    passage: null,
    segmentId: null,
    status: 'queued',
    progress: 0,
    error: '',
    startedAt: null,
    finishedAt: null,
  };
}

async function playProgress(
  pipeline: CanvasPipeline,
  task: PipelineTask,
  node: CanvasNode,
): Promise<boolean> {
  const steps = Math.max(1, Math.ceil(canvasDuration(node) / TICK_MS));
  for (let step = 1; step < steps; step++) {
    await pause(TICK_MS);
    if (pipeline.cancelled) {
      return false;
    }
    task.progress = Math.round((step / steps) * PERCENT);
    emitTask(pipeline, task);
  }
  await pause(TICK_MS);
  return !pipeline.cancelled;
}

async function runTask(
  book: CanvasBook,
  pipeline: CanvasPipeline,
  task: PipelineTask,
): Promise<void> {
  const node = pipeline.graph.nodes.find((item) => item.id === task.chapterId);
  task.status = 'running';
  task.startedAt = stampNow();
  emitTask(pipeline, task);
  if (!node || !(await playProgress(pipeline, task, node))) {
    return;
  }
  const result = canvasResultOf(pipeline.graph, node);
  pipeline.graph.results.set(node.id, result);
  book.results.set(node.id, result);
  task.status = 'completed';
  task.progress = PERCENT;
  task.finishedAt = stampNow();
  emitTask(pipeline, task);
}

function cancelRest(pipeline: CanvasPipeline): void {
  for (const task of pipeline.snapshot.tasks) {
    if (task.status === 'queued' || task.status === 'running') {
      task.status = 'cancelled';
      task.finishedAt = stampNow();
      emitTask(pipeline, task);
    }
  }
}

async function runPipeline(state: CanvasMockState, pipeline: CanvasPipeline): Promise<void> {
  const book = bookOf(state, pipeline.snapshot.projectId ?? 0);
  await pause(START_DELAY_MS);
  pipeline.snapshot.startedAt = stampNow();
  emit(pipeline, { type: 'started', pipeline: pipeline.snapshot });
  for (const task of pipeline.snapshot.tasks) {
    if (pipeline.cancelled) {
      break;
    }
    await runTask(book, pipeline, task);
  }
  cancelRest(pipeline);
  const snapshot = pipeline.snapshot;
  snapshot.status = pipeline.cancelled ? 'cancelled' : snapshot.failed > 0 ? 'failed' : 'completed';
  snapshot.finishedAt = stampNow();
  state.pipelines.delete(snapshot.id);
  book.history.unshift(clone(snapshot));
  emit(pipeline, { type: 'finished', pipeline: snapshot });
}

function startCanvas(state: CanvasMockState, args: Record<string, unknown>): PipelineSnapshot {
  const requests = args['tasks'] as TaskRequest[];
  const params = clone(args['params'] as CanvasRunParams);
  const projectId = projectIdOf(args);
  const snapshot: PipelineSnapshot = {
    id: state.nextPipeline,
    novelId: null,
    projectId,
    kind: CANVAS_KIND,
    target: '',
    status: 'running',
    total: requests.length,
    done: 0,
    failed: 0,
    createdAt: stampNow(),
    startedAt: null,
    finishedAt: null,
    tasks: requests.map(taskOf),
  };
  state.nextPipeline += 1;
  const pipeline: CanvasPipeline = {
    snapshot,
    graph: {
      nodes: params.nodes,
      links: params.links,
      results: new Map(params.nodes.map((node) => [node.id, node.result])),
    },
    sink: args['onEvent'] as EventSink,
    cancelled: false,
  };
  state.pipelines.set(snapshot.id, pipeline);
  void runPipeline(state, pipeline);
  return clone(snapshot);
}

function cancelCanvas(state: CanvasMockState, args: Record<string, unknown>): boolean | null {
  const pipeline = state.pipelines.get(Number(args['pipelineId']));
  if (!pipeline) {
    return null;
  }
  pipeline.cancelled = true;
  return true;
}

function canvasHistoryOf(
  state: CanvasMockState,
  args: Record<string, unknown>,
): PipelineSnapshot[] {
  const projectId = args['projectId'];
  return projectId === undefined || projectId === null
    ? []
    : clone(bookOf(state, Number(projectId)).history);
}

function fallbackOf(
  fallback: IpcHandlers,
  command: string,
  args: Record<string, unknown>,
): unknown {
  const handler = fallback[command];
  return handler ? handler(args) : undefined;
}

function historyList(
  state: CanvasMockState,
  fallback: IpcHandlers,
  args: Record<string, unknown>,
): PipelineSnapshot[] {
  const base = (fallbackOf(fallback, 'pipeline_history_list', args) ?? []) as PipelineSnapshot[];
  return [...canvasHistoryOf(state, args), ...base];
}

export function canvasHandlers(
  variant: CanvasVariant = 'default',
  fallback: IpcHandlers = {},
): IpcHandlers {
  const state: CanvasMockState = {
    variant,
    books: new Map(),
    pipelines: new Map(),
    nextPipeline: FIRST_PIPELINE_ID,
  };
  return {
    ...libraryAssetHandlers(),
    canvas_get: (args) => getCanvas(state, args),
    canvas_save: (args) => saveCanvas(state, args),
    canvas_node_result: (args) => nodeResult(state, args),
    pipeline_start: (args) =>
      args['kind'] === CANVAS_KIND
        ? startCanvas(state, args)
        : fallbackOf(fallback, 'pipeline_start', args),
    pipeline_cancel: (args) =>
      cancelCanvas(state, args) ?? fallbackOf(fallback, 'pipeline_cancel', args),
    pipeline_history_list: (args) => historyList(state, fallback, args),
  };
}
