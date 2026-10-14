import { ComponentFixture } from '@angular/core/testing';
import { ChapterRow, WireKnowledge } from '@services/models/novel.models';
import { PipelineSnapshot, PipelineStatus, PipelineTask } from '@services/models/pipeline.models';
import { ProjectSummary } from '@services/models/project.models';
import { CastCandidate, CastMember, Script, ScriptBlock } from '@services/models/scripting.models';
import { BlockType, newScript, ScriptUnit, WireUnit } from '@services/models/scripting.models';
import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';

import { find, flush } from './dom';
import { FakeIpc } from './fake-ipc';
import { CHAPTER, CHAPTER_CONTENT } from './novel-fixtures';
import { pipelineTask } from './pipelines';
import { ALPHA_PROJECT_ID, createProjectWorld, projectRow } from './project-fixtures';
import { ProjectWorld } from './project-fixtures';

type Args = Record<string, unknown> | undefined;

export const AUDIOBOOK_PROJECT_ID = ALPHA_PROJECT_ID;

export const FILM_PROJECT_ID = 4;

export const BLANK_PROJECT_ID = 5;

export const FILM_NOVEL_PROJECT_ID = 6;

export const SCRIPT_PIPELINE_ID = 21;

export const SERVER_FIRST_BLOCK = 100;

export const CHAPTER_COUNT = 3;

const UNIT_CONFLICT = 'changed since it was read; reload before saving';

const STAMP_BASE = Date.UTC(2026, 11, 2, 10, 0, 0);

const FILM_MODULES: ProjectSummary['modules'] = [
  'scripting',
  'world',
  'lookbook',
  'canvas',
  'exporter',
];

export interface ScriptingWorld extends ProjectWorld {
  scripting: FakeScripting;
}

export interface ScriptingWorldOptions {
  analyzed?: number[];
  script?: Script | null;
}

function failure(command: string, code: string, detail: string): DesktopIpcError {
  return new DesktopIpcError(command, { code, detail });
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stampAt(tick: number): string {
  return new Date(STAMP_BASE + tick * 1000).toISOString();
}

function nextColor(cast: CastMember[]): number {
  return cast.reduce((max, member) => Math.max(max, member.c), -1) + 1;
}

function sameName(first: string, second: string): boolean {
  return first.trim().toLowerCase() === second.trim().toLowerCase();
}

function isPersisted(unit: WireUnit): boolean {
  return unit.chapterId === null || unit.blocks !== null;
}

function isUsed(script: Script, id: string): boolean {
  return script.units.some((unit) => (unit.blocks ?? []).some((block) => block.who === id));
}

export function chapterIdOf(seq: number): string {
  return `c0ffee${String(seq).padStart(26, '0')}`;
}

export function chapterRowOf(seq: number): ChapterRow {
  return { ...CHAPTER, id: chapterIdOf(seq), seq, title: `Chapter ${seq}`, wordCount: seq * 100 };
}

export function scriptChapters(count = CHAPTER_COUNT): ChapterRow[] {
  return Array.from({ length: count }, (_, index) => chapterRowOf(index + 1));
}

export function scriptBlock(
  id: string,
  type: BlockType,
  text = '',
  overrides: Partial<ScriptBlock> = {},
): ScriptBlock {
  return {
    id,
    type,
    text,
    who: '',
    paren: '',
    ms: 0,
    loc: '',
    time: 'MORNING',
    shot: 'WIDE',
    ext: '',
    ref: null,
    beat: '',
    refs: [],
    chars: [],
    ...overrides,
  };
}

export function chapterUnitWith(seq: number, blocks: ScriptBlock[] | null): ScriptUnit {
  return {
    id: chapterIdOf(seq),
    chapterId: chapterIdOf(seq),
    no: seq,
    ch: seq,
    chs: null,
    title: '',
    blocks,
    meta: null,
    updated: '',
  };
}

export function metaUnit(seq: number, blocks: number, words: number): ScriptUnit {
  return { ...chapterUnitWith(seq, null), meta: { blocks, words } };
}

export function audiobookScript(units: ScriptUnit[] = [], seq = 0): Script {
  return newScript('audiobook', { units, seq });
}

export function filmScript(
  blocks: ScriptBlock[] | null = null,
  seq = 0,
  overrides: Partial<ScriptUnit> = {},
): Script {
  const unit: ScriptUnit = {
    id: 'U01',
    chapterId: null,
    no: 1,
    ch: null,
    chs: null,
    title: '',
    blocks,
    meta: null,
    updated: '',
    ...overrides,
  };
  return newScript('film', { units: [unit], useq: 1, seq });
}

export function castMember(id: string, name: string, c: number): CastMember {
  return { id, name, kind: 'extra', c };
}

export function scriptingProjects(): ProjectSummary[] {
  return [
    projectRow(AUDIOBOOK_PROJECT_ID, 'Alpha Audiobook', {
      novelId: CHAPTER.novelId,
      srcKind: 'original',
      srcLang: 'ZH',
    }),
    projectRow(FILM_PROJECT_ID, 'Film Series', {
      template: 'filmseries',
      modules: FILM_MODULES,
    }),
    projectRow(BLANK_PROJECT_ID, 'Blank Canvas', { template: 'blank', modules: [] }),
    projectRow(FILM_NOVEL_PROJECT_ID, 'Film From Novel', {
      template: 'filmseries',
      modules: FILM_MODULES,
      novelId: CHAPTER.novelId,
      srcKind: 'original',
      srcLang: 'ZH',
    }),
  ];
}

export function scriptSnapshot(
  projectId: number,
  status: PipelineStatus,
  tasks: PipelineTask[],
  partial: Partial<PipelineSnapshot> = {},
): PipelineSnapshot {
  return {
    id: SCRIPT_PIPELINE_ID,
    novelId: CHAPTER.novelId,
    projectId,
    kind: 'script',
    target: 'src',
    status,
    total: tasks.length,
    done: tasks.filter((task) => task.status === 'completed').length,
    failed: tasks.filter((task) => task.status === 'failed').length,
    createdAt: '2026-12-02T10:00:00Z',
    startedAt: null,
    finishedAt: null,
    params: {},
    tasks,
    ...partial,
  };
}

export function scriptTask(
  seq: number,
  status: PipelineTask['status'],
  progress: number,
): PipelineTask {
  return { ...pipelineTask(status, progress, chapterIdOf(seq)), id: seq };
}

export function knowledgeBook(analyzed: number[], names: string[]): WireKnowledge {
  return {
    lang: 'src',
    ontology: { version: 1, yaml: '', types: [], predicates: [], rules: [] },
    items: names.map((name, index) => ({
      kind: 'entity',
      id: `kb-${index + 1}`,
      type: 'character',
      name,
      titles: [],
      aliases: [],
      ev: [{ chapter: 1, p: 1, q: name, verified: true }],
      stale: [],
    })),
    analyzed: Object.fromEntries(
      analyzed.map((seq) => [
        seq,
        { at: '2026-12-01T10:00:00Z', entities: 1, facts: 0, stale: false },
      ]),
    ),
  };
}

export class FakeScripting {
  script: Script | null;
  private clock = 0;
  private castSeq = 0;
  private nextBlock = SERVER_FIRST_BLOCK;

  constructor(
    readonly ipc: FakeIpc,
    seed: Script | null,
  ) {
    this.script = seed ? clone(seed) : null;
    this.register();
  }

  unit(id: string): ScriptUnit | undefined {
    return this.script?.units.find((unit) => unit.id === id);
  }

  blocksOf(id: string): ScriptBlock[] {
    return this.unit(id)?.blocks ?? [];
  }

  externalEdit(id: string, blocks: ScriptBlock[]): void {
    const unit = this.unit(id);
    if (unit) {
      unit.blocks = blocks;
      unit.updated = this.tick();
    }
  }

  private tick(): string {
    this.clock += 1;
    return stampAt(this.clock);
  }

  private require(command: string): Script {
    if (!this.script) {
      throw failure(command, 'not_found', 'this project has no script yet');
    }
    return this.script;
  }

  private get(): Script | null {
    return this.script ? clone(this.script) : null;
  }

  private create(args: Args): Script {
    if (!this.script) {
      const input = clone(args?.['script'] as Script);
      this.script = { ...input, cast: [], units: input.units.filter(isPersisted) };
    }
    return clone(this.script);
  }

  private save(args: Args): null {
    const incoming = clone(args?.['script'] as Script);
    const disk = this.require('preproduction_scripting_save');
    this.script = { ...incoming, cast: disk.cast, units: incoming.units.filter(isPersisted) };
    return null;
  }

  private remove(): null {
    this.script = null;
    return null;
  }

  private unitSave(args: Args): ScriptUnit {
    const script = this.require('preproduction_scripting_unit_save');
    const unit = clone(args?.['unit'] as ScriptUnit);
    const disk = script.units.find((item) => item.id === unit.id);
    if (disk && disk.updated !== unit.updated) {
      throw failure(
        'preproduction_scripting_unit_save',
        'invalid_input',
        `unit ${unit.id} ${UNIT_CONFLICT}`,
      );
    }
    if (unit.chapterId !== null && unit.blocks === null) {
      script.units = script.units.filter((item) => item.id !== unit.id);
      return unit;
    }
    const known = new Set((disk?.blocks ?? []).map((block) => block.id));
    const blocks =
      unit.blocks?.map((block) =>
        known.has(block.id) ? block : { ...block, id: `B${this.nextBlock++}` },
      ) ?? null;
    const saved = { ...unit, blocks, updated: this.tick() };
    script.units = disk
      ? script.units.map((item) => (item.id === unit.id ? saved : item))
      : [...script.units, saved];
    script.seq = Math.max(script.seq, this.nextBlock - 1);
    return clone(saved);
  }

  private castAdd(args: Args): CastMember[] {
    const script = this.require('preproduction_scripting_cast_add');
    const name = String(args?.['name']).trim();
    if (!name) {
      throw failure('preproduction_scripting_cast_add', 'invalid_input', 'name must not be empty');
    }
    if (!script.cast.some((member) => sameName(member.name, name))) {
      this.castSeq += 1;
      script.cast.push(castMember(`spk${this.castSeq}`, name, nextColor(script.cast)));
    }
    return clone(script.cast);
  }

  private castRename(args: Args): CastMember[] {
    const script = this.require('preproduction_scripting_cast_rename');
    const id = String(args?.['id']);
    const name = String(args?.['name']).trim();
    const clash = script.cast.some((member) => member.id !== id && sameName(member.name, name));
    const target = script.cast.find((member) => member.id === id);
    if (target && name && !clash) {
      target.name = name;
    }
    return clone(script.cast);
  }

  private castRemove(args: Args): CastMember[] {
    const script = this.require('preproduction_scripting_cast_remove');
    const id = String(args?.['id']);
    if (!isUsed(script, id)) {
      script.cast = script.cast.filter((member) => member.id !== id);
    }
    return clone(script.cast);
  }

  private castImport(args: Args): CastMember[] {
    const script = this.require('preproduction_scripting_cast_import');
    for (const candidate of args?.['candidates'] as CastCandidate[]) {
      const taken = script.cast.some(
        (member) => member.id === candidate.id || sameName(member.name, candidate.name),
      );
      if (!taken && candidate.name.trim()) {
        script.cast.push({
          id: candidate.id,
          name: candidate.name.trim(),
          kind: 'kb',
          c: nextColor(script.cast),
        });
      }
    }
    return clone(script.cast);
  }

  private register(): void {
    this.ipc
      .on('preproduction_scripting_get', this.get.bind(this))
      .on('preproduction_scripting_create', this.create.bind(this))
      .on('preproduction_scripting_save', this.save.bind(this))
      .on('preproduction_scripting_delete', this.remove.bind(this))
      .on('preproduction_scripting_unit_save', this.unitSave.bind(this))
      .on('preproduction_scripting_cast_add', this.castAdd.bind(this))
      .on('preproduction_scripting_cast_rename', this.castRename.bind(this))
      .on('preproduction_scripting_cast_remove', this.castRemove.bind(this))
      .on('preproduction_scripting_cast_import', this.castImport.bind(this));
  }
}

export function createScriptingWorld(options: ScriptingWorldOptions = {}): ScriptingWorld {
  const world = createProjectWorld({
    chapters: scriptChapters(),
    projects: scriptingProjects(),
  });
  world.ipc.reply('novel_chapter_read', [{ n: 1, text: CHAPTER_CONTENT, hashcheck: 'hash-1' }]);
  world.ipc.reply('novel_knowledge_get', knowledgeBook(options.analyzed ?? [1, 2], ['Lin', 'Wei']));
  return { ...world, scripting: new FakeScripting(world.ipc, options.script ?? null) };
}

export async function editText(
  fixture: ComponentFixture<unknown>,
  testId: string,
  value: string,
): Promise<void> {
  const field = find(fixture, testId);
  if (!field) {
    throw new Error(`nothing to edit for ${testId}`);
  }
  field.textContent = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await flush(fixture);
}

export async function pressKey(
  fixture: ComponentFixture<unknown>,
  testId: string,
  key: string,
  init: KeyboardEventInit = {},
): Promise<void> {
  const field = find(fixture, testId);
  if (!field) {
    throw new Error(`nothing to press ${key} on for ${testId}`);
  }
  field.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  );
  await flush(fixture);
}
