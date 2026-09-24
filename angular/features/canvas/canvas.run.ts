import { PipelineTask } from '@services/models/pipeline.models';

import { clearedError, markDirty, patchNodes } from './canvas.edit';
import { CanvasGraph, CanvasNode, CanvasResult, CanvasState } from './canvas.models';
import { nodeOf, usesFlow, usesRemote } from './canvas.rules';
import { withNewVersion } from './canvas.versions';

export interface RunFailure {
  node: string;
  text: string;
}

export const CANVAS_KIND = 'canvas';

const MAX_RANDOM_SEED = 999999;
const PERCENT = 100;

export function withoutStaleErrors(graph: CanvasGraph): CanvasGraph {
  const stale = graph.nodes.filter((node) => node.status === 'error').map((node) => node.id);
  return patchNodes(graph, stale, clearedError);
}

export function queuedGraph(graph: CanvasGraph, order: string[]): CanvasGraph {
  const dirty = order.filter((id) => nodeOf(graph, id)?.dirty);
  return markDirty(graph, dirty);
}

function isFlowTask(graph: CanvasGraph, id: string): boolean {
  const node = nodeOf(graph, id);
  return !!node && usesFlow(node);
}

export function flowTasks(graph: CanvasGraph, tasks: string[]): string[] {
  return tasks.filter(isFlowTask.bind(null, graph));
}

export function queuedOrder(graph: CanvasGraph, order: string[]): string[] {
  return order.filter((id) => nodeOf(graph, id)?.dirty);
}

export function beginRun(state: CanvasState, order: string[], now: number): CanvasState {
  const graph = patchNodes(state.graph, order, () => ({ status: 'queued', progress: 0 }));
  const run = { pipelineId: null, order, index: 0, startedAt: now };
  return { ...state, graph, run };
}

export function rejectRun(state: CanvasState, failures: RunFailure[]): CanvasState {
  const texts = new Map(failures.map((failure) => [failure.node, failure.text]));
  const ids = failures.map((failure) => failure.node);
  const graph = patchNodes(state.graph, ids, (node) => ({
    status: 'error',
    error: texts.get(node.id) ?? null,
  }));
  return { ...state, graph, selection: ids.slice(0, 1) };
}

export function withPipeline(state: CanvasState, pipelineId: number): CanvasState {
  return state.run ? { ...state, run: { ...state.run, pipelineId } } : state;
}

function afterRun(node: CanvasNode): Partial<CanvasNode> {
  const control = node.values['control_after_run'];
  const seed = Number(node.values['seed']);
  if (node.type !== 't2i' || usesRemote(node) || control === 'fixed') {
    return {};
  }
  const next = control === 'increment' ? seed + 1 : Math.floor(Math.random() * MAX_RANDOM_SEED);
  return { values: { ...node.values, seed: next }, dirty: true };
}

function completedNode(node: CanvasNode): CanvasNode {
  const done: CanvasNode = { ...node, status: 'done', progress: 0, dirty: false, error: null };
  return { ...done, ...afterRun(done) };
}

function settled(node: CanvasNode): Partial<CanvasNode> {
  const waiting = node.status === 'queued' || node.status === 'running';
  return waiting ? { status: node.result ? 'done' : 'idle', progress: 0 } : {};
}

function started(state: CanvasState, task: PipelineTask): CanvasState {
  const progress = Math.min(1, Math.max(0, task.progress / PERCENT));
  const graph = patchNodes(state.graph, [task.chapterId], () => ({
    status: 'running',
    progress,
    error: null,
  }));
  const index = state.run ? state.run.order.indexOf(task.chapterId) : -1;
  const run = state.run && index >= 0 ? { ...state.run, index } : state.run;
  return { ...state, graph, run };
}

function completed(state: CanvasState, nodeId: string): CanvasState {
  const nodes = state.graph.nodes.map((node) => (node.id === nodeId ? completedNode(node) : node));
  const dirty = nodes.find((node) => node.id === nodeId)?.dirty ?? false;
  const graph = dirty ? markDirty({ ...state.graph, nodes }, [nodeId]) : { ...state.graph, nodes };
  const index = state.run ? state.run.order.indexOf(nodeId) + 1 : 0;
  const run = state.run ? { ...state.run, index: Math.max(state.run.index, index) } : null;
  return { ...state, graph, run };
}

function failed(state: CanvasState, nodeId: string, message: string): CanvasState {
  const patch = { status: 'error', progress: 0, error: message } as const;
  return { ...state, graph: patchNodes(state.graph, [nodeId], () => patch) };
}

function cancelled(state: CanvasState, nodeId: string): CanvasState {
  return { ...state, graph: patchNodes(state.graph, [nodeId], settled) };
}

export function applyTask(state: CanvasState, task: PipelineTask): CanvasState {
  if (!state.run) {
    return state;
  }
  switch (task.status) {
    case 'running':
      return started(state, task);
    case 'completed':
      return completed(state, task.chapterId);
    case 'failed':
      return failed(state, task.chapterId, task.error);
    case 'cancelled':
      return cancelled(state, task.chapterId);
    default:
      return state;
  }
}

export function withResult(
  state: CanvasState,
  nodeId: string,
  result: CanvasResult | null,
  at: string,
): CanvasState {
  if (!result) {
    return state;
  }
  const nodes = state.graph.nodes.map((node) =>
    node.id === nodeId ? withNewVersion(node, result, at) : node,
  );
  return { ...state, graph: { ...state.graph, nodes } };
}

export function finishRun(state: CanvasState): CanvasState {
  const nodes = state.graph.nodes.map((node) => ({ ...node, ...settled(node) }));
  return { ...state, graph: { ...state.graph, nodes }, run: null };
}
