import { CharacterBook, CharacterRunParams } from '@features/character/character.models';
import { CharacterSheetTask, ImportSheetRequest } from '@features/character/character.models';
import { SheetFile } from '@features/character/character.models';
import { progressOf } from '@features/character/character.rules';
import { CHARACTER_KIND } from '@features/character/character.run';
import { stampNow } from '@features/production/audiobook/audiobook.rules';
import { KnowledgeFact, WireKnowledge } from '@services/models/novel.models';
import { PipelineEvent, PipelineSnapshot, PipelineTask } from '@services/models/pipeline.models';
import { TaskRequest } from '@services/models/pipeline.models';
import { ProjectModuleState } from '@services/models/project.models';

import { GOOGLE_FLOW_SESSION } from '../features/settings-browser.mocks';
import { sheetArt } from './character.art';
import { seedCharacterBooks } from './character.fixtures';
import { libraryAssetHandlers } from './library-management.mocks';
import { evidence } from './novel-knowledge.fixtures';
import { projectModuleStatesFor } from './project-management.fixtures';
import { IpcHandlers } from './screen.mocks';

const GENERATE_MS = 1600;
const FIRST_PIPELINE_ID = 9300;
const IMPORT_MS = 400;
const PERCENT = 100;
const PICKED_FILE = 'D:/Art/harbor-master-sheet.png';

const LOOK_FACTS: KnowledgeFact[] = [
  {
    id: 'F90',
    kind: 'fact',
    pred: 'appearance',
    subject: 'E6',
    object: null,
    stale: [],
    ev: [evidence(2, 2, 'đôi găng tay đen và chiếc trâm hình mặt trời trên cổ áo nhung')],
  },
  {
    id: 'F91',
    kind: 'fact',
    pred: 'appearance',
    subject: 'E16',
    object: null,
    stale: [],
    ev: [evidence(2, 4, 'lưng còng, quấn chiếc khăn len xám đã sờn')],
  },
  {
    id: 'F92',
    kind: 'fact',
    pred: 'age',
    subject: 'E16',
    object: null,
    stale: [],
    ev: [evidence(2, 4, 'một bà lão đã ngoài bảy mươi')],
  },
];

interface EventSink {
  emit?: (event: PipelineEvent) => void;
  onmessage?: (event: PipelineEvent) => void;
}

interface CharacterPipeline {
  snapshot: PipelineSnapshot;
  sheets: CharacterSheetTask[];
  sink: EventSink;
  cancelled: boolean;
}

export interface CharacterMockState {
  books: Record<number, CharacterBook>;
  seq: number;
  nextPipeline: number;
  pipelines: Map<number, CharacterPipeline>;
  results: Map<string, SheetFile>;
}

interface SheetOwner {
  projectId: number;
  characterId: string;
  outfitId: string;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function projectIdOf(args: Record<string, unknown>): number {
  return Number(args['projectId']);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function artFor(state: CharacterMockState, owner: SheetOwner): string {
  const character = state.books[owner.projectId]?.characters.find(
    (item) => item.id === owner.characterId,
  );
  const outfit = character?.outfits.find((item) => item.id === owner.outfitId);
  state.seq += 1;
  return sheetArt({
    look: character?.look ?? '',
    outfit: outfit?.desc ?? '',
    base: outfit?.base ?? false,
    seed: state.seq,
  });
}

function resultKey(projectId: number, characterId: string, outfitId: string): string {
  return `${projectId}:${characterId}:${outfitId}`;
}

function emit(pipeline: CharacterPipeline, event: PipelineEvent): void {
  const send = pipeline.sink.emit ?? pipeline.sink.onmessage;
  send?.(clone(event));
}

function emitTask(pipeline: CharacterPipeline, task: PipelineTask): void {
  const tasks = pipeline.snapshot.tasks;
  pipeline.snapshot.done = tasks.filter((item) => item.status === 'completed').length;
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

function sheetOf(
  state: CharacterMockState,
  projectId: number,
  sheet: CharacterSheetTask,
): SheetFile {
  return {
    path: artFor(state, { projectId, ...sheet }),
    source: 'generated',
    engine: sheet.engine,
    prompt: sheet.prompt,
    reference: sheet.referencePath !== null,
    at: new Date().toISOString(),
  };
}

async function runTask(
  state: CharacterMockState,
  pipeline: CharacterPipeline,
  task: PipelineTask,
): Promise<void> {
  const projectId = pipeline.snapshot.projectId ?? 0;
  const sheet = pipeline.sheets.find((item) => item.key === task.chapterId);
  task.status = 'running';
  task.startedAt = stampNow();
  emitTask(pipeline, task);
  await delay(GENERATE_MS);
  if (pipeline.cancelled || !sheet) {
    return;
  }
  state.results.set(
    resultKey(projectId, sheet.characterId, sheet.outfitId),
    sheetOf(state, projectId, sheet),
  );
  task.status = 'completed';
  task.progress = PERCENT;
  task.finishedAt = stampNow();
  emitTask(pipeline, task);
}

async function generateSheet(
  state: CharacterMockState,
  args: Record<string, unknown>,
): Promise<SheetFile> {
  const projectId = projectIdOf(args);
  const sheet = args['sheet'] as CharacterSheetTask;
  await delay(GENERATE_MS);
  const file = sheetOf(state, projectId, sheet);
  state.results.set(resultKey(projectId, sheet.characterId, sheet.outfitId), file);
  return clone(file);
}

function cancelRest(pipeline: CharacterPipeline): void {
  for (const task of pipeline.snapshot.tasks) {
    if (task.status === 'queued' || task.status === 'running') {
      task.status = 'cancelled';
      task.finishedAt = stampNow();
      emitTask(pipeline, task);
    }
  }
}

async function runPipeline(state: CharacterMockState, pipeline: CharacterPipeline): Promise<void> {
  pipeline.snapshot.startedAt = stampNow();
  emit(pipeline, { type: 'started', pipeline: pipeline.snapshot });
  for (const task of pipeline.snapshot.tasks) {
    if (pipeline.cancelled) {
      break;
    }
    await runTask(state, pipeline, task);
  }
  cancelRest(pipeline);
  const snapshot = pipeline.snapshot;
  snapshot.status = pipeline.cancelled ? 'cancelled' : 'completed';
  snapshot.finishedAt = stampNow();
  state.pipelines.delete(snapshot.id);
  emit(pipeline, { type: 'finished', pipeline: snapshot });
}

function startPipeline(state: CharacterMockState, args: Record<string, unknown>): PipelineSnapshot {
  const requests = args['tasks'] as TaskRequest[];
  const params = clone(args['params'] as CharacterRunParams);
  const snapshot: PipelineSnapshot = {
    id: state.nextPipeline,
    novelId: null,
    projectId: projectIdOf(args),
    kind: CHARACTER_KIND,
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
  const pipeline: CharacterPipeline = {
    snapshot,
    sheets: params.sheets,
    sink: args['onEvent'] as EventSink,
    cancelled: false,
  };
  state.pipelines.set(snapshot.id, pipeline);
  void runPipeline(state, pipeline);
  return clone(snapshot);
}

function cancelPipeline(state: CharacterMockState, args: Record<string, unknown>): boolean | null {
  const pipeline = state.pipelines.get(Number(args['pipelineId']));
  if (!pipeline) {
    return null;
  }
  pipeline.cancelled = true;
  return true;
}

function sheetResult(state: CharacterMockState, args: Record<string, unknown>): SheetFile | null {
  const key = resultKey(projectIdOf(args), String(args['characterId']), String(args['outfitId']));
  return state.results.get(key) ?? null;
}

function fallbackOf(
  fallback: IpcHandlers,
  command: string,
  args: Record<string, unknown>,
): unknown {
  const handler = fallback[command];
  return handler ? handler(args) : undefined;
}

async function importSheet(
  state: CharacterMockState,
  library: IpcHandlers,
  args: Record<string, unknown>,
): Promise<SheetFile> {
  const request = args['request'] as ImportSheetRequest;
  await delay(IMPORT_MS);
  const source = request.source;
  const path =
    source.kind === 'library'
      ? String(library['library_image_thumb']({ id: source.imageId }))
      : artFor(state, request);
  return {
    path,
    source: source.kind === 'library' ? 'library' : 'uploaded',
    engine: null,
    prompt: '',
    reference: false,
    at: new Date().toISOString(),
  };
}

function withLooks(wire: WireKnowledge): WireKnowledge {
  return wire.items.length > 0 ? { ...wire, items: [...wire.items, ...LOOK_FACTS] } : wire;
}

function progressRow(book: CharacterBook): ProjectModuleState {
  const { done, total } = progressOf(book);
  const state = total > 0 && done === total ? 'done' : done > 0 ? 'doing' : 'idle';
  return { id: 'character', state, done, total, note: `${done}/${total} characters` };
}

function modulesOf(
  state: CharacterMockState,
  fallback: IpcHandlers,
  args: Record<string, unknown>,
): ProjectModuleState[] {
  const projectId = projectIdOf(args);
  const source = fallback['project_modules'];
  const rows = (source ? source(args) : projectModuleStatesFor(projectId)) as ProjectModuleState[];
  const book = state.books[projectId];
  return book ? rows.map((row) => (row.id === 'character' ? progressRow(book) : row)) : rows;
}

export function createCharacterState(): CharacterMockState {
  return {
    books: seedCharacterBooks(),
    seq: 0,
    nextPipeline: FIRST_PIPELINE_ID,
    pipelines: new Map(),
    results: new Map(),
  };
}

export function characterHandlers(
  fallback: IpcHandlers,
  state: CharacterMockState = createCharacterState(),
): IpcHandlers {
  const library = libraryAssetHandlers();
  return {
    character_get: (args) => {
      const book = state.books[projectIdOf(args)];
      return book ? clone(book) : null;
    },
    character_save: (args) => {
      state.books[projectIdOf(args)] = clone(args['book'] as CharacterBook);
    },
    character_sheet_result: (args) => sheetResult(state, args),
    character_sheet_generate: (args) => generateSheet(state, args),
    pipeline_start: (args) =>
      args['kind'] === CHARACTER_KIND
        ? startPipeline(state, args)
        : fallbackOf(fallback, 'pipeline_start', args),
    pipeline_cancel: (args) =>
      cancelPipeline(state, args) ?? fallbackOf(fallback, 'pipeline_cancel', args),
    browser_session_list: () => [GOOGLE_FLOW_SESSION],
    character_sheet_import: (args) => importSheet(state, library, args),
    character_sheet_pick: () => PICKED_FILE,
    library_image_list: library['library_image_list'],
    library_image_thumb: library['library_image_thumb'],
    project_modules: (args) => modulesOf(state, fallback, args),
    novel_knowledge_get: (args) =>
      withLooks(fallback['novel_knowledge_get'](args) as WireKnowledge),
  };
}
