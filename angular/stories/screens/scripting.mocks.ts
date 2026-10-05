import { replaceUnit, scriptProgress } from '@features/preproduction/scripting/scripting.rules';
import { WireChapter, WireKnowledge, WireTranslation } from '@services/models/novel.models';
import { ProjectModuleState } from '@services/models/project.models';
import {
  addCastMember,
  CastCandidate,
  CastMember,
  findUnit,
} from '@services/models/scripting.models';
import { importKbCast, KbSnapshot, removeCastMember } from '@services/models/scripting.models';
import { renameCastMember, Script, ScriptBlock } from '@services/models/scripting.models';
import { ScriptUnit } from '@services/models/scripting.models';

import { LANTERN_CHAPTERS, LANTERN_VI, LANTERN_VI_TITLES } from './novel-translation.fixtures';
import { projectModuleStatesFor } from './project-management.fixtures';
import { IpcHandlers } from './screen.mocks';
import { seedScripts, TEA_WOMAN } from './scripting.fixtures';

const THIRD_CHAPTER = 3;

const BLANK_UNIT: ScriptUnit = {
  id: '',
  chapterId: null,
  no: 0,
  ch: null,
  chs: null,
  title: '',
  blocks: null,
  meta: null,
  updated: '',
};

export interface ScriptingState {
  scripts: Record<number, Script>;
  progress: Record<number, ProjectModuleState>;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function numberArg(args: Record<string, unknown>, key: string): number {
  return Number(args[key]);
}

function scriptOf(state: ScriptingState, args: Record<string, unknown>): Script {
  const script = state.scripts[numberArg(args, 'projectId')];
  if (!script) {
    throw { code: 'not_found', detail: 'This project has no script yet.' };
  }
  return script;
}

function hasScriptingModule(projectId: number): boolean {
  return projectModuleStatesFor(projectId).some((row) => row.id === 'scripting');
}

function refreshProgress(state: ScriptingState, projectId: number): void {
  const script = state.scripts[projectId];
  if (script && hasScriptingModule(projectId)) {
    state.progress[projectId] = scriptProgress(script);
  }
}

function store(state: ScriptingState, projectId: number, script: Script): void {
  state.scripts[projectId] = script;
  refreshProgress(state, projectId);
}

function saveScript(state: ScriptingState, args: Record<string, unknown>): void {
  store(state, numberArg(args, 'projectId'), clone(args['script'] as Script));
}

function createScript(state: ScriptingState, args: Record<string, unknown>): Script {
  const projectId = numberArg(args, 'projectId');
  state.scripts[projectId] ??= { ...clone(args['script'] as Script), cast: [] };
  refreshProgress(state, projectId);
  return clone(state.scripts[projectId]);
}

function requireUnchanged(sent: ScriptUnit, current: ScriptUnit | undefined): void {
  if (sent.updated !== (current?.updated ?? '')) {
    throw { code: 'invalid_input', detail: `Unit ${sent.id} changed since it was read.` };
  }
}

function allocatedBlocks(
  sent: ScriptUnit,
  current: ScriptUnit | undefined,
  seq: number,
): { blocks: ScriptBlock[] | null; seq: number } {
  const known = new Set((current?.blocks ?? []).map((block) => block.id));
  let next = seq;
  const blocks =
    sent.blocks?.map((block) => {
      if (known.has(block.id)) {
        return block;
      }
      next += 1;
      return { ...block, id: `B${next}` };
    }) ?? null;
  return { blocks, seq: next };
}

function saveUnit(state: ScriptingState, args: Record<string, unknown>): ScriptUnit {
  const projectId = numberArg(args, 'projectId');
  const script = scriptOf(state, args);
  const sent: ScriptUnit = { ...BLANK_UNIT, ...clone(args['unit'] as Partial<ScriptUnit>) };
  const current = findUnit(script, sent.id);
  requireUnchanged(sent, current);
  const allocated = allocatedBlocks(sent, current, script.seq);
  const saved: ScriptUnit = {
    ...sent,
    blocks: allocated.blocks,
    updated: new Date().toISOString(),
  };
  const next = current
    ? replaceUnit(script, saved)
    : { ...script, units: [...script.units, saved] };
  store(state, projectId, { ...next, seq: allocated.seq });
  return clone(saved);
}

function stringArg(args: Record<string, unknown>, key: string): string {
  return String(args[key]);
}

function storeCast(
  state: ScriptingState,
  args: Record<string, unknown>,
  next: Script,
): CastMember[] {
  store(state, numberArg(args, 'projectId'), next);
  return clone(next.cast);
}

function addCast(state: ScriptingState, args: Record<string, unknown>): CastMember[] {
  const script = scriptOf(state, args);
  const id = `spk${script.cast.length}`;
  return storeCast(state, args, addCastMember(script, stringArg(args, 'name'), id).script);
}

function renameCast(state: ScriptingState, args: Record<string, unknown>): CastMember[] {
  const script = scriptOf(state, args);
  const next = renameCastMember(script, stringArg(args, 'id'), stringArg(args, 'name'));
  return storeCast(state, args, next);
}

function removeCast(state: ScriptingState, args: Record<string, unknown>): CastMember[] {
  const script = scriptOf(state, args);
  return storeCast(state, args, removeCastMember(script, stringArg(args, 'id')));
}

function importCast(state: ScriptingState, args: Record<string, unknown>): CastMember[] {
  const script = scriptOf(state, args);
  const characters = (args['candidates'] as CastCandidate[]).map((candidate) => ({
    ...candidate,
    refs: [],
  }));
  const kb: KbSnapshot = { analyzed: [], characters, places: [] };
  return storeCast(state, args, importKbCast(script, kb).script);
}

function modulesOf(state: ScriptingState, args: Record<string, unknown>): ProjectModuleState[] {
  const projectId = numberArg(args, 'projectId');
  const progress = state.progress[projectId];
  return projectModuleStatesFor(projectId).map((row) =>
    row.id === 'scripting' && progress ? { ...progress } : row,
  );
}

function thirdChapter(): WireChapter {
  const paragraphs = LANTERN_CHAPTERS[THIRD_CHAPTER - 1].paragraphs;
  return {
    title: LANTERN_VI_TITLES[THIRD_CHAPTER - 1],
    paragraphs: paragraphs.map((_, index) => ({
      n: index + 1,
      originalHashcheck: `mock-${THIRD_CHAPTER}-${index + 1}`,
      text: LANTERN_VI[`${THIRD_CHAPTER}.${index + 1}`],
      note: '',
    })),
  };
}

export function withThirdChapter(wire: WireTranslation, target: string): WireTranslation {
  const id = `ch-${THIRD_CHAPTER}`;
  if (target !== 'VI' || wire.chapters[id]) {
    return wire;
  }
  return { ...wire, chapters: { ...wire.chapters, [id]: thirdChapter() } };
}

function withTeaWoman(wire: WireKnowledge): WireKnowledge {
  return wire.items.length > 0 ? { ...wire, items: [...wire.items, clone(TEA_WOMAN)] } : wire;
}

function knowledgeHandlers(base: IpcHandlers): IpcHandlers {
  const source = base['novel_knowledge_get'];
  return source
    ? { novel_knowledge_get: (args) => withTeaWoman(source(args) as WireKnowledge) }
    : {};
}

export function createScriptingState(): ScriptingState {
  return { scripts: seedScripts(), progress: {} };
}

export function scriptingHandlers(
  base: IpcHandlers,
  state: ScriptingState = createScriptingState(),
): IpcHandlers {
  return {
    preproduction_scripting_get: (args) => {
      const script = state.scripts[numberArg(args, 'projectId')];
      return script ? clone(script) : null;
    },
    preproduction_scripting_create: (args) => createScript(state, args),
    preproduction_scripting_save: (args) => saveScript(state, args),
    preproduction_scripting_unit_save: (args) => saveUnit(state, args),
    preproduction_scripting_cast_add: (args) => addCast(state, args),
    preproduction_scripting_cast_rename: (args) => renameCast(state, args),
    preproduction_scripting_cast_remove: (args) => removeCast(state, args),
    preproduction_scripting_cast_import: (args) => importCast(state, args),
    project_modules: (args) => modulesOf(state, args),
    ...knowledgeHandlers(base),
    novel_translation_get: (args) =>
      withThirdChapter(
        base['novel_translation_get'](args) as WireTranslation,
        String(args['target']),
      ),
  };
}
