import { BlockType, CastMember, ChapterRange, Script } from '@services/models/scripting.models';
import { ScriptBlock, ScriptChange, ScriptConfig } from '@services/models/scripting.models';
import { appendUnit, configOf, ScriptPreset, ScriptUnit } from '@services/models/scripting.models';
import { findBlock, findUnit, hasFreeUnits, NARRATOR_EXT } from '@services/models/scripting.models';

import { defaultAudioBlocks } from './scripting.default';
import { BlockIds, BlockPatch } from './scripting.models';
import { MoveDirection } from './scripting.models';
import { ScriptSource } from './scripting.models';
import { BLOCK_TYPES, DEFAULT_PAUSE_MS, isScreenplay } from './scripting.rules';
import { firstSpeaker, makeBlock, MAX_PAUSE_MS } from './scripting.rules';
import { NEXT_BLOCK_TYPE, replaceUnit, SCREENPLAY_NEXT_BLOCK_TYPE } from './scripting.rules';
import { SPEECH_TYPES } from './scripting.rules';

type Speech = Pick<ScriptBlock, 'who' | 'ext'>;

const NO_SPEECH: Speech = { who: '', ext: '' };

const NO_VIEW = {};

function unchanged(script: Script): ScriptChange {
  return { script, view: NO_VIEW };
}

function idsOf(script: Script): BlockIds {
  return { seq: script.seq };
}

function withBlocks(
  script: Script,
  unit: ScriptUnit,
  blocks: ScriptBlock[],
  ids: BlockIds,
): Script {
  return { ...replaceUnit(script, { ...unit, blocks }), seq: ids.seq };
}

function lastDialogueSpeaker(blocks: ScriptBlock[]): string | null {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    if (blocks[index].type === 'dialogue' && blocks[index].who) {
      return blocks[index].who;
    }
  }
  return null;
}

function narratorId(cast: CastMember[]): string {
  return cast.find((member) => member.kind === 'narrator')?.id ?? '';
}

function defaultSpeech(
  config: ScriptConfig,
  type: BlockType,
  cast: CastMember[],
  blocks: ScriptBlock[],
): Speech {
  if (type === 'dialogue') {
    return { ...NO_SPEECH, who: lastDialogueSpeaker(blocks) ?? firstSpeaker(cast) };
  }
  if (type === 'narration' && isScreenplay(config)) {
    return { who: narratorId(cast), ext: NARRATOR_EXT };
  }
  return NO_SPEECH;
}

function isSpeechChange(from: BlockType, to: BlockType): boolean {
  return from !== to && SPEECH_TYPES.includes(from) && SPEECH_TYPES.includes(to);
}

function retypedSpeech(
  config: ScriptConfig,
  block: ScriptBlock,
  type: BlockType,
  cast: CastMember[],
  blocks: ScriptBlock[],
): Speech {
  const kept = isSpeechChange(block.type, type) ? NO_SPEECH : block;
  const fallback = defaultSpeech(config, type, cast, blocks);
  return { who: kept.who || fallback.who, ext: kept.ext || fallback.ext };
}

function sharesRow(after: ScriptBlock | undefined, type: BlockType): boolean {
  return !!after && !!after.ref && type !== 'heading' && type !== 'pause';
}

export function insertBlock(
  script: Script,
  unitId: string,
  afterId: string | null,
  type: BlockType,
  cast: CastMember[],
  extra: Partial<ScriptBlock> = {},
): ScriptChange {
  const unit = findUnit(script, unitId);
  if (!unit?.blocks) {
    return unchanged(script);
  }
  const after = findBlock(unit, afterId);
  const at = after ? unit.blocks.indexOf(after) + 1 : unit.blocks.length;
  return insertAt(script, { unit, blocks: unit.blocks, at, type, cast, extra });
}

export function insertBlockBefore(
  script: Script,
  unitId: string,
  beforeId: string,
  type: BlockType,
  cast: CastMember[],
): ScriptChange {
  const unit = findUnit(script, unitId);
  const before = findBlock(unit, beforeId);
  if (!unit?.blocks || !before) {
    return unchanged(script);
  }
  const at = unit.blocks.indexOf(before);
  return insertAt(script, { unit, blocks: unit.blocks, at, type, cast, extra: {} });
}

interface InsertPlan {
  unit: ScriptUnit;
  blocks: ScriptBlock[];
  at: number;
  type: BlockType;
  cast: CastMember[];
  extra: Partial<ScriptBlock>;
}

function insertAt(script: Script, plan: InsertPlan): ScriptChange {
  const { unit, at, type } = plan;
  const ids = idsOf(script);
  const after = at > 0 ? plan.blocks[at - 1] : undefined;
  const row = sharesRow(after, type);
  const block = makeBlock(ids, type, {
    ...defaultSpeech(script.cfg, type, plan.cast, plan.blocks),
    ref: row && after ? after.ref : null,
    ...plan.extra,
  });
  const blocks = [...plan.blocks.slice(0, at), block, ...plan.blocks.slice(at)];
  return {
    script: withBlocks(script, unit, blocks, ids),
    view: { sel: block.id, focus: block.id },
  };
}

export function removeBlock(script: Script, unitId: string, blockId: string): ScriptChange {
  const unit = findUnit(script, unitId);
  const block = findBlock(unit, blockId);
  if (!unit?.blocks || !block) {
    return unchanged(script);
  }
  const at = unit.blocks.indexOf(block);
  const blocks = unit.blocks.filter((item) => item !== block);
  const near = blocks[Math.max(0, at - 1)];
  return {
    script: withBlocks(script, unit, blocks, idsOf(script)),
    view: {
      sel: near ? near.id : null,
      focus: near && BLOCK_TYPES[near.type].text ? near.id : null,
    },
  };
}

export function setBlockType(
  script: Script,
  unitId: string,
  blockId: string,
  type: BlockType,
  cast: CastMember[],
): ScriptChange {
  const unit = findUnit(script, unitId);
  const block = findBlock(unit, blockId);
  if (!unit?.blocks || !block) {
    return unchanged(script);
  }
  const next: ScriptBlock = {
    ...block,
    type,
    ...retypedSpeech(script.cfg, block, type, cast, unit.blocks),
    ms: type === 'pause' && !block.ms ? DEFAULT_PAUSE_MS : block.ms,
  };
  const blocks = unit.blocks.map((item) => (item === block ? next : item));
  return {
    script: withBlocks(script, unit, blocks, idsOf(script)),
    view: { focus: BLOCK_TYPES[type].text ? block.id : null },
  };
}

export function pauseMs(seconds: number): number {
  return Math.max(
    0,
    Math.min(MAX_PAUSE_MS, Math.round((Number.isNaN(seconds) ? 0 : seconds) * 1000)),
  );
}

export function applyPatch(block: ScriptBlock, patch: BlockPatch): ScriptBlock {
  return {
    ...block,
    text: patch.text ?? block.text,
    who: patch.who ?? block.who,
    paren: patch.paren ?? block.paren,
    loc: patch.loc === undefined ? block.loc : patch.loc.toUpperCase(),
    time: patch.time ?? block.time,
    shot: patch.shot ?? block.shot,
    ext: patch.ext ?? block.ext,
    beat: patch.beat ?? block.beat,
    ms: patch.seconds === undefined ? block.ms : pauseMs(patch.seconds),
  };
}

export function patchBlock(
  script: Script,
  unitId: string,
  blockId: string,
  patch: BlockPatch,
): ScriptChange {
  const unit = findUnit(script, unitId);
  const block = findBlock(unit, blockId);
  if (!unit?.blocks || !block) {
    return unchanged(script);
  }
  const blocks = unit.blocks.map((item) => (item === block ? applyPatch(block, patch) : item));
  return { script: withBlocks(script, unit, blocks, idsOf(script)), view: NO_VIEW };
}

export function moveBlock(
  script: Script,
  unitId: string,
  blockId: string,
  direction: MoveDirection,
): ScriptChange {
  const unit = findUnit(script, unitId);
  const block = findBlock(unit, blockId);
  if (!unit?.blocks || !block) {
    return unchanged(script);
  }
  const from = unit.blocks.indexOf(block);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (to < 0 || to >= unit.blocks.length) {
    return unchanged(script);
  }
  const blocks = [...unit.blocks];
  blocks[from] = unit.blocks[to];
  blocks[to] = block;
  return {
    script: withBlocks(script, unit, blocks, idsOf(script)),
    view: { sel: block.id },
  };
}

export function typeAfterEnter(config: ScriptConfig, type: BlockType): BlockType {
  const next = isScreenplay(config) ? SCREENPLAY_NEXT_BLOCK_TYPE : NEXT_BLOCK_TYPE;
  const candidates: BlockType[] = [next[type], 'narration', 'action', 'dialogue'];
  const picked = candidates.find((candidate) => config.types.includes(candidate));
  return picked ?? config.types.find((candidate) => BLOCK_TYPES[candidate].text) ?? type;
}

export function cycleType(config: ScriptConfig, type: BlockType, backwards: boolean): BlockType {
  const texts = config.types.filter((candidate) => BLOCK_TYPES[candidate].text);
  if (texts.length === 0) {
    return type;
  }
  const at = texts.indexOf(type);
  return texts[(at + (backwards ? -1 : 1) + texts.length) % texts.length];
}

export function startUnit(script: Script, unitId: string, cast: CastMember[]): ScriptChange {
  const unit = findUnit(script, unitId);
  if (!unit) {
    return unchanged(script);
  }
  const emptied: Script = replaceUnit(script, { ...unit, blocks: [], meta: null });
  return insertBlock(emptied, unitId, null, script.cfg.types[0], cast);
}

export function setUnitTitle(script: Script, unitId: string, title: string): Script {
  const unit = findUnit(script, unitId);
  return unit ? replaceUnit(script, { ...unit, title: title.trim() }) : script;
}

export function addUnitWith(script: Script, chs: ChapterRange | null): Script {
  return appendUnit(script, { chs });
}

export function canRemoveUnit(script: Script, unitId: string): boolean {
  return script.cfg.freeUnits && script.units.length > 1 && !!findUnit(script, unitId);
}

export function removeUnit(script: Script, unitId: string): ScriptChange {
  if (!canRemoveUnit(script, unitId)) {
    return unchanged(script);
  }
  const at = script.units.findIndex((unit) => unit.id === unitId);
  const units = script.units.filter((unit) => unit.id !== unitId);
  const next = units[Math.min(at, units.length - 1)];
  return { script: { ...script, units }, view: { unit: next.id, sel: null } };
}

function clearBlocks(unit: ScriptUnit): ScriptUnit {
  return { ...unit, blocks: null };
}

export function setPreset(script: Script, preset: ScriptPreset): Script {
  const free = script.units.filter((unit) => unit.chapterId === null).map(clearBlocks);
  const base: Script = {
    ...script,
    cfg: configOf(preset),
    choose: false,
    units: hasFreeUnits(preset) ? free : [],
  };
  return hasFreeUnits(preset) && free.length === 0 ? appendUnit(base) : base;
}

function sameBlock(candidate: ScriptBlock, fresh: ScriptBlock): boolean {
  return (
    candidate.type === fresh.type &&
    candidate.ref === fresh.ref &&
    (fresh.type === 'pause' ? candidate.ms === fresh.ms : candidate.text === fresh.text)
  );
}

function reuseIds(fresh: ScriptBlock[], old: ScriptBlock[]): ScriptBlock[] {
  const used = new Set<string>();
  return fresh.map((block) => {
    const same = old.find((candidate) => !used.has(candidate.id) && sameBlock(candidate, block));
    if (!same) {
      return block;
    }
    used.add(same.id);
    return { ...block, id: same.id };
  });
}

export function applyDefault(
  script: Script,
  unitId: string,
  source: ScriptSource | null,
): Script | null {
  const unit = findUnit(script, unitId);
  if (!unit || !source) {
    return null;
  }
  const ids = idsOf(script);
  const fresh = defaultAudioBlocks(ids, source.list);
  const next: ScriptUnit = {
    ...unit,
    blocks: reuseIds(fresh, unit.blocks ?? []),
    meta: null,
  };
  return { ...replaceUnit(script, next), seq: ids.seq };
}
