import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { IntegrationContextService } from '@services/integration-context.service';
import { PipelineEvent, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { TaskRequest } from '@services/models/pipeline.models';
import { trackPipeline, withoutPipeline, withStarted } from '@services/models/pipeline.models';
import { toProjectError } from '@services/models/project.models';
import { PipelineContextService } from '@services/pipeline-context.service';
import { PipelineStoreService } from '@services/pipeline-store.service';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastTone } from '@shared/toast/toast.models';
import { ToastService } from '@shared/toast/toast.service';

import { boundsOrigin, clipboardOf, pasteClipboard } from './canvas.clipboard';
import { FLOW_SESSION_ID } from './canvas.defs';
import { aligned, createNode, groupPatched, markDirty, moved, newGroup } from './canvas.edit';
import { NodeMove, patchNodes, snapValue, touched, withCollapsed } from './canvas.edit';
import { withEnabled, withLink, withoutLink, withoutNodes, withValue } from './canvas.edit';
import { CanvasClipboard, CanvasDocument, CanvasEndpoint, CanvasGraph } from './canvas.models';
import { CanvasGroup, CanvasNode, CanvasNodeDef, CanvasNodeOutput } from './canvas.models';
import { CanvasRunParams, CanvasState, CanvasValue, CanvasView } from './canvas.models';
import { CANVAS_MEDIA_SCHEME, resultOfOutput } from './canvas.output';
import { CanvasResourceService } from './canvas.resources.service';
import { CanvasResourceIssue, clampValue, inputLinks, linkRejection } from './canvas.rules';
import { missingInputs, nextId, nodeDef, nodeOf, normalizeGraph } from './canvas.rules';
import { producesMedia, runOrder, unresolvedResources, widgetLabel } from './canvas.rules';
import { applyTask, beginRun, CANVAS_KIND, finishRun, flowTasks, queuedGraph } from './canvas.run';
import { queuedOrder, rejectRun, RunFailure, withoutStaleErrors, withPipeline } from './canvas.run';
import { withResult } from './canvas.run';
import { fromDocument, toDocument } from './canvas.storage';
import { withoutVersion, withVersion } from './canvas.versions';

export interface CanvasPreview {
  projectId: number;
  nodeId: string;
  no: number | null;
}

export interface CanvasFocusRequest {
  projectId: number;
  nodeId: string;
  seq: number;
}

const DUPLICATE_OFFSET = 40;

function stateFromDocument(
  projectId: number,
  document: CanvasDocument,
  previous?: CanvasState,
): CanvasState {
  const restored = fromDocument(document);
  return {
    projectId,
    graph: normalizeGraph(restored.graph),
    view: restored.view,
    selection: [],
    snap: previous?.snap ?? true,
    run: null,
    unsaved: false,
  };
}

function taskRequestOf(nodeId: string): TaskRequest {
  return { chapterId: nodeId, passage: null };
}

function withSelection(state: CanvasState, ids: string[]): CanvasState {
  const selection = ids.filter((id) => nodeOf(state.graph, id) !== undefined);
  return { ...state, selection };
}

function withNode(state: CanvasState, node: CanvasNode): CanvasState {
  const graph = { ...state.graph, nodes: [...state.graph.nodes, node] };
  return { ...withSelection(touched(state, graph), [node.id]) };
}

function withTitle(state: CanvasState, nodeId: string, title: string): CanvasState {
  return touched(
    state,
    patchNodes(state.graph, [nodeId], () => ({ title })),
  );
}

function allEnabled(graph: CanvasGraph, ids: string[]): boolean {
  return graph.nodes.filter((node) => ids.includes(node.id)).every((node) => node.enabled);
}

function allCollapsed(graph: CanvasGraph, ids: string[]): boolean {
  const nodes = graph.nodes.filter((node) => ids.includes(node.id));
  return nodes.length > 0 && nodes.every((node) => node.collapsed);
}

function existingIds(graph: CanvasGraph, ids: string[]): string[] {
  return ids.filter((id) => nodeOf(graph, id) !== undefined);
}

@Injectable({ providedIn: 'root' })
export class CanvasService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly pipelineStore = inject(PipelineStoreService);
  private readonly language = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly workspace = inject(WorkspaceContextService);
  private readonly resources = inject(CanvasResourceService);
  private readonly integration = inject(IntegrationContextService);
  private readonly states = signal<Record<number, CanvasState>>({});
  private readonly clipboard = signal<CanvasClipboard | null>(null);
  private readonly loads = new Map<number, Promise<void>>();
  private readonly pipelines = signal<PipelineSnapshot[]>([]);
  private readonly finishedIds = new Set<number>();
  private focusSeq = 0;
  private workspacePath: string | null | undefined = undefined;

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly focusRequest = signal<CanvasFocusRequest | null>(null);
  readonly preview = signal<CanvasPreview | null>(null);
  readonly running = this.pipelines.asReadonly();

  constructor() {
    effect(this.syncWorkspace.bind(this));
    inject(PipelineContextService).register(this.running);
  }

  stateOf(projectId: number): CanvasState | null {
    return this.states()[projectId] ?? null;
  }

  node(projectId: number, nodeId: string): CanvasNode | undefined {
    const state = this.stateOf(projectId);
    return state ? nodeOf(state.graph, nodeId) : undefined;
  }

  hasClipboard(): boolean {
    return this.clipboard() !== null;
  }

  ensureLoaded(projectId: number): Promise<void> {
    if (this.stateOf(projectId)) {
      return Promise.resolve();
    }
    return this.loads.get(projectId) ?? this.beginLoad(projectId);
  }

  async reload(projectId: number): Promise<void> {
    const state = this.stateOf(projectId);
    if (state && (state.unsaved || state.run)) {
      return;
    }
    await (this.loads.get(projectId) ?? this.beginLoad(projectId));
  }

  select(projectId: number, ids: string[]): void {
    this.commit(projectId, (state) => withSelection(state, ids));
  }

  toggleSelect(projectId: number, id: string): void {
    this.commit(projectId, (state) => {
      const next = state.selection.includes(id)
        ? state.selection.filter((item) => item !== id)
        : [...state.selection, id];
      return withSelection(state, next);
    });
  }

  addNode(projectId: number, type: string, x: number, y: number): CanvasNode {
    const state = this.requireState(projectId);
    const def = nodeDef(type);
    const id = nextId(
      'n',
      state.graph.nodes.map((node) => node.id),
    );
    const position = { x: snapValue(state.snap, x), y: snapValue(state.snap, y) };
    const node = createNode(def, id, this.titleOf(def), position);
    this.commit(projectId, (current) => withNode(current, node));
    return node;
  }

  moveNodes(projectId: number, moves: NodeMove[], commit: boolean): void {
    this.commit(projectId, (state) => moved(state, moves, commit));
  }

  deleteNodes(projectId: number, ids: string[]): void {
    const state = this.stateOf(projectId);
    const doomed = state ? existingIds(state.graph, ids) : [];
    if (!state || doomed.length === 0) {
      return;
    }
    if (state.run && doomed.some((id) => state.run?.order.includes(id))) {
      this.notify('canvas.toast.stopBeforeDelete', {}, 'warning');
      return;
    }
    this.commit(projectId, (current) => ({
      ...withSelection(
        touched(current, withoutNodes(current.graph, doomed)),
        current.selection.filter((id) => !doomed.includes(id)),
      ),
    }));
    this.notifyCount('canvas.toast.deleted.one', 'canvas.toast.deleted.other', doomed.length);
  }

  duplicate(projectId: number, ids: string[]): void {
    const state = this.stateOf(projectId);
    const clip = state ? clipboardOf(state.graph, ids) : null;
    if (clip) {
      const corner = boundsOrigin(clip.nodes);
      this.applyPaste(projectId, clip, {
        x: corner.x + DUPLICATE_OFFSET,
        y: corner.y + DUPLICATE_OFFSET,
      });
    }
  }

  copy(projectId: number, ids: string[]): void {
    const state = this.stateOf(projectId);
    const clip = state ? clipboardOf(state.graph, ids) : null;
    if (clip) {
      this.clipboard.set(clip);
      this.notifyCount('canvas.toast.copied.one', 'canvas.toast.copied.other', clip.nodes.length);
    }
  }

  paste(projectId: number, x: number, y: number): void {
    const clip = this.clipboard();
    if (clip) {
      this.applyPaste(projectId, clip, { x, y });
    }
  }

  setValue(projectId: number, nodeId: string, key: string, raw: CanvasValue): void {
    const node = this.node(projectId, nodeId);
    const widget = node ? nodeDef(node.type).widgets.find((item) => item.key === key) : undefined;
    if (!node || !widget) {
      return;
    }
    const value = clampValue(widget, raw);
    if (node.values[key] !== value) {
      this.edit(projectId, (graph) => withValue(graph, nodeId, key, value));
    }
  }

  setTitle(projectId: number, nodeId: string, title: string): void {
    const node = this.node(projectId, nodeId);
    const next = title.trim() || (node ? this.titleOf(nodeDef(node.type)) : '');
    if (node && node.title !== next) {
      this.commit(projectId, (state) => withTitle(state, nodeId, next));
    }
  }

  setEnabled(projectId: number, ids: string[], enabled: boolean): void {
    this.edit(projectId, (graph) => withEnabled(graph, existingIds(graph, ids), enabled));
  }

  toggleEnabled(projectId: number, ids: string[]): void {
    this.edit(projectId, (graph) =>
      withEnabled(graph, existingIds(graph, ids), !allEnabled(graph, ids)),
    );
  }

  toggleCollapse(projectId: number, ids: string[]): void {
    this.edit(projectId, (graph) => withCollapsed(graph, ids, !allCollapsed(graph, ids)));
  }

  align(projectId: number, ids: string[], axis: 'x' | 'y'): void {
    this.edit(projectId, (graph) => aligned(graph, ids, axis));
  }

  connect(projectId: number, from: CanvasEndpoint, to: CanvasEndpoint): boolean {
    const state = this.stateOf(projectId);
    if (!state) {
      return false;
    }
    const rejection = linkRejection(state.graph, from, to);
    if (rejection === 'loop') {
      this.notify('canvas.toast.loop', {}, 'danger');
    }
    if (rejection) {
      return false;
    }
    const same = inputLinks(state.graph, to.node, to.slot).some(
      (link) => link.from.node === from.node && link.from.slot === from.slot,
    );
    if (!same) {
      this.edit(projectId, (graph) => withLink(graph, from, to));
    }
    return true;
  }

  unlink(projectId: number, linkId: string): void {
    this.edit(projectId, (graph) => withoutLink(graph, linkId));
  }

  addGroup(projectId: number, rect: { x: number; y: number; w: number; h: number }): CanvasGroup {
    const state = this.requireState(projectId);
    const title = this.language.translate('canvas.node.group');
    const group = newGroup(state.graph, title, rect, state.snap);
    this.edit(projectId, (graph) => ({ ...graph, groups: [...graph.groups, group] }));
    return group;
  }

  updateGroup(
    projectId: number,
    groupId: string,
    patch: Partial<Omit<CanvasGroup, 'id'>>,
    commit: boolean,
  ): void {
    this.commit(projectId, (state) => groupPatched(state, groupId, patch, commit));
  }

  removeGroup(projectId: number, groupId: string): void {
    this.edit(projectId, (graph) => ({
      ...graph,
      groups: graph.groups.filter((group) => group.id !== groupId),
    }));
  }

  setSnap(projectId: number, snap: boolean): void {
    this.commit(projectId, (state) => ({ ...state, snap }));
  }

  selectVersion(projectId: number, nodeId: string, no: number): void {
    if (this.versionLocked(projectId, nodeId)) {
      return;
    }
    this.edit(projectId, (graph) => withVersion(graph, nodeId, no));
  }

  deleteVersion(projectId: number, nodeId: string, no: number): void {
    if (this.versionLocked(projectId, nodeId)) {
      return;
    }
    this.edit(projectId, (graph) => withoutVersion(graph, nodeId, no));
  }

  openPreview(projectId: number, nodeId: string, no?: number): void {
    const node = this.node(projectId, nodeId);
    if (node?.result) {
      this.preview.set({ projectId, nodeId, no: no ?? node.version });
    }
  }

  showPreviewVersion(no: number): void {
    const preview = this.preview();
    if (preview) {
      this.preview.set({ ...preview, no });
    }
  }

  closePreview(): void {
    this.preview.set(null);
  }

  requestFocus(projectId: number, nodeId: string): void {
    if (!this.node(projectId, nodeId)) {
      return;
    }
    this.select(projectId, [nodeId]);
    this.focusSeq += 1;
    this.focusRequest.set({ projectId, nodeId, seq: this.focusSeq });
  }

  isRunning(projectId: number): boolean {
    return (this.stateOf(projectId)?.run ?? null) !== null;
  }

  async clear(projectId: number): Promise<void> {
    const state = this.stateOf(projectId);
    const view = state?.view ?? null;
    const graph: CanvasGraph = { nodes: [], links: [], groups: [] };
    await this.ipc.invoke<void>('canvas_save', { projectId, graph: toDocument(graph, view) });
    if (state) {
      this.store(projectId, { ...state, graph, selection: [], unsaved: false });
    }
    if (this.preview()?.projectId === projectId) {
      this.preview.set(null);
    }
  }

  async save(projectId: number, view: CanvasView | null): Promise<void> {
    if (await this.persist(projectId, view)) {
      this.notify('canvas.toast.saved', {}, 'success');
    }
  }

  run(projectId: number): Promise<void> {
    return this.launch(projectId);
  }

  retry(projectId: number, nodeId: string): Promise<void> {
    const state = this.stateOf(projectId);
    if (state && !state.run && nodeOf(state.graph, nodeId)) {
      this.store(projectId, { ...state, graph: markDirty(state.graph, [nodeId]) });
    }
    return this.launch(projectId);
  }

  async stop(projectId: number): Promise<void> {
    const pipelineId = this.stateOf(projectId)?.run?.pipelineId ?? null;
    if (pipelineId === null) {
      return;
    }
    try {
      await this.pipelineStore.cancel(pipelineId);
    } catch (cause) {
      this.notify('canvas.toast.stopFailed', { reason: toProjectError(cause).detail }, 'danger');
    }
  }

  reset(): void {
    this.states.set({});
    this.clipboard.set(null);
    this.loads.clear();
    this.focusRequest.set(null);
    this.preview.set(null);
    this.pipelines.set([]);
    this.finishedIds.clear();
    this.loading.set(false);
    this.error.set(null);
  }

  private beginLoad(projectId: number): Promise<void> {
    const pending = this.load(projectId).finally(this.endLoad.bind(this, projectId));
    this.loads.set(projectId, pending);
    return pending;
  }

  private endLoad(projectId: number): void {
    this.loads.delete(projectId);
  }

  private async load(projectId: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const document = await this.ipc.invoke<CanvasDocument>('canvas_get', { projectId });
      const previous = this.stateOf(projectId) ?? undefined;
      this.store(projectId, stateFromDocument(projectId, document, previous));
    } catch (cause) {
      this.error.set(toProjectError(cause).detail);
    } finally {
      this.loading.set(false);
    }
  }

  private versionLocked(projectId: number, nodeId: string): boolean {
    const locked = this.stateOf(projectId)?.run?.order.includes(nodeId) ?? false;
    if (locked) {
      this.notify('canvas.toast.stopBeforeVersion', {}, 'warning');
    }
    return locked;
  }

  private requireState(projectId: number): CanvasState {
    const state = this.stateOf(projectId);
    if (!state) {
      throw new Error(`Canvas project ${projectId} is not loaded`);
    }
    return state;
  }

  private store(projectId: number, state: CanvasState): void {
    this.states.set({ ...this.states(), [projectId]: state });
  }

  private commit(projectId: number, change: (state: CanvasState) => CanvasState): void {
    const before = this.stateOf(projectId);
    if (!before) {
      return;
    }
    const next = change(before);
    if (next !== before) {
      this.store(projectId, next);
    }
  }

  private edit(projectId: number, change: (graph: CanvasGraph) => CanvasGraph): void {
    this.commit(projectId, (state) => touched(state, change(state.graph)));
  }

  private applyPaste(
    projectId: number,
    clip: CanvasClipboard,
    origin: { x: number; y: number },
  ): void {
    this.commit(projectId, (state) => {
      const result = pasteClipboard(state.graph, clip, { origin, snap: state.snap });
      return withSelection(touched(state, result.graph), result.ids);
    });
  }

  private titleOf(def: CanvasNodeDef): string {
    return this.language.translate(def.titleKey as LanguageKey);
  }

  private async launch(projectId: number): Promise<void> {
    await this.resources.ensureLoaded(projectId);
    const state = this.stateOf(projectId);
    if (!state) {
      return;
    }
    if (state.run) {
      this.notify('canvas.toast.alreadyRunning', {}, 'info');
      return;
    }
    const graph = withoutStaleErrors(state.graph);
    const order = runOrder(graph);
    if (order.length === 0) {
      this.notify('canvas.toast.nothingToRun', {}, 'danger');
      return;
    }
    const failures = this.launchFailures(graph, order);
    if (failures.length > 0) {
      this.rejectLaunch(projectId, { ...state, graph }, failures);
      return;
    }
    const queued = queuedGraph(graph, order);
    const tasks = queuedOrder(queued, order);
    if (tasks.length === 0) {
      this.store(projectId, { ...state, graph });
      this.notify('canvas.toast.upToDate', {}, 'info');
      return;
    }
    const flow = flowTasks(queued, tasks);
    if (flow.length > 0 && !(await this.integration.isBrowserConnected(FLOW_SESSION_ID))) {
      this.rejectFlow(projectId, { ...state, graph }, flow);
      return;
    }
    this.store(projectId, beginRun({ ...state, graph: queued }, tasks, Date.now()));
    await this.dispatch(projectId, { order, nodes: queued.nodes, links: queued.links }, tasks);
  }

  private launchFailures(graph: CanvasGraph, order: string[]): RunFailure[] {
    const inputs = missingInputs(graph, order).map((entry) => this.failureOf(graph, entry));
    const resolves = this.resources.resolves.bind(this.resources);
    const resources = unresolvedResources(graph, order, resolves)
      .filter((issue) => !inputs.some((failure) => failure.node === issue.node))
      .map(this.resourceFailureOf.bind(this));
    return [...inputs, ...resources];
  }

  private rejectFlow(projectId: number, state: CanvasState, nodes: string[]): void {
    const text = this.language.translate('canvas.error.flowNotConnected');
    this.store(
      projectId,
      rejectRun(
        state,
        nodes.map((node) => ({ node, text })),
      ),
    );
    this.notify('canvas.toast.flowNotConnected', {}, 'danger');
  }

  private rejectLaunch(projectId: number, state: CanvasState, failures: RunFailure[]): void {
    this.store(projectId, rejectRun(state, failures));
    this.notifyCount(
      'canvas.toast.missingInputs.one',
      'canvas.toast.missingInputs.other',
      failures.length,
      'danger',
    );
  }

  private resourceFailureOf(issue: CanvasResourceIssue): RunFailure {
    return {
      node: issue.node,
      text: this.language.translate('canvas.error.missingResource', {
        input: widgetLabel(issue.key),
      }),
    };
  }

  private failureOf(graph: CanvasGraph, entry: { node: string; slot: number }): RunFailure {
    const node = nodeOf(graph, entry.node);
    const input = node ? nodeDef(node.type).inputs[entry.slot].name : '';
    return {
      node: entry.node,
      text: this.language.translate('canvas.error.missingInput', { input }),
    };
  }

  private async dispatch(
    projectId: number,
    params: CanvasRunParams,
    tasks: string[],
  ): Promise<void> {
    try {
      const snapshot = await this.pipelineStore.start(
        { kind: CANVAS_KIND, projectId, tasks: tasks.map(taskRequestOf), params },
        this.handleEvent.bind(this, projectId),
      );
      this.trackStarted(projectId, snapshot);
    } catch (cause) {
      this.commit(projectId, finishRun);
      this.notify('canvas.toast.startFailed', { reason: toProjectError(cause).detail }, 'danger');
    }
  }

  private trackStarted(projectId: number, snapshot: PipelineSnapshot): void {
    if (this.finishedIds.has(snapshot.id)) {
      return;
    }
    this.commit(projectId, (state) => withPipeline(state, snapshot.id));
    if (!this.pipelines().some((pipeline) => pipeline.id === snapshot.id)) {
      this.pipelines.set(withStarted(this.pipelines(), snapshot));
    }
  }

  private handleEvent(projectId: number, event: PipelineEvent): void {
    if (event.type === 'finished') {
      this.finish(projectId, event.pipeline);
      return;
    }
    if (event.type === 'started' && this.finishedIds.has(event.pipeline.id)) {
      return;
    }
    if (event.type === 'started') {
      this.commit(projectId, (state) => withPipeline(state, event.pipeline.id));
    }
    this.pipelines.set(trackPipeline(this.pipelines(), event));
    if (event.type === 'task') {
      this.applyPipelineTask(projectId, event.task);
    }
  }

  private applyPipelineTask(projectId: number, task: PipelineTask): void {
    this.commit(projectId, (state) => applyTask(state, task));
    const graph = this.stateOf(projectId)?.graph;
    if (task.status === 'completed' && graph && producesMedia(graph, task.chapterId)) {
      void this.fetchResult(projectId, task.chapterId);
    }
  }

  private async fetchResult(projectId: number, nodeId: string): Promise<void> {
    try {
      const output = await this.ipc.invoke<CanvasNodeOutput | null>('canvas_node_result', {
        projectId,
        nodeId,
      });
      const result = resultOfOutput(output, this.mediaUrlOf.bind(this));
      const at = new Date().toISOString();
      this.commit(projectId, (state) => withResult(state, nodeId, result, at));
    } catch (cause) {
      this.notify('canvas.toast.resultFailed', { reason: toProjectError(cause).detail }, 'danger');
      return;
    }
    await this.persist(projectId, this.stateOf(projectId)?.view ?? null);
  }

  private async persist(projectId: number, view: CanvasView | null): Promise<boolean> {
    const graph = this.stateOf(projectId)?.graph;
    if (!graph) {
      return false;
    }
    try {
      await this.ipc.invoke<void>('canvas_save', { projectId, graph: toDocument(graph, view) });
      this.commit(projectId, (state) => ({ ...state, view, unsaved: state.graph !== graph }));
      return true;
    } catch (cause) {
      this.notify('canvas.toast.saveFailed', { reason: toProjectError(cause).detail }, 'danger');
      return false;
    }
  }

  private mediaUrlOf(path: string): string {
    return this.ipc.mediaUrl(CANVAS_MEDIA_SCHEME, path);
  }

  private finish(projectId: number, pipeline: PipelineSnapshot): void {
    this.finishedIds.add(pipeline.id);
    this.pipelines.set(withoutPipeline(this.pipelines(), pipeline.id));
    const run = this.stateOf(projectId)?.run;
    if (!run || (run.pipelineId !== null && run.pipelineId !== pipeline.id)) {
      return;
    }
    const seconds = ((Date.now() - run.startedAt) / 1000).toFixed(1);
    this.commit(projectId, finishRun);
    this.announce(pipeline, seconds);
  }

  private announce(pipeline: PipelineSnapshot, seconds: string): void {
    if (pipeline.failed > 0) {
      this.notifyCount(
        'canvas.toast.runFailed.one',
        'canvas.toast.runFailed.other',
        pipeline.failed,
        'danger',
      );
      return;
    }
    if (pipeline.status === 'cancelled') {
      this.notify('canvas.toast.runCancelled', {}, 'info');
      return;
    }
    this.notify('canvas.toast.runDone', { ran: pipeline.done, seconds }, 'success');
  }

  private notify(key: LanguageKey, params: LanguageParams, tone: ToastTone = 'info'): void {
    this.toasts.show(this.language.translate(key, params), tone);
  }

  private notifyCount(
    one: LanguageKey,
    other: LanguageKey,
    count: number,
    tone: ToastTone = 'info',
  ): void {
    this.notify(count === 1 ? one : other, { count }, tone);
  }

  private syncWorkspace(): void {
    const path = this.workspace.current()?.path ?? null;
    untracked(this.applyWorkspace.bind(this, path));
  }

  private applyWorkspace(path: string | null): void {
    if (path !== this.workspacePath) {
      this.workspacePath = path;
      this.reset();
    }
  }
}
