import { ProjectModuleState } from '@services/models/project.models';
import { BlockType, CastMember, ChapterRange, Script } from '@services/models/scripting.models';
import { ScriptBlock } from '@services/models/scripting.models';
import { ScriptConfig, ScriptPreset, ScriptUnit } from '@services/models/scripting.models';
import { countWords, NARRATOR_ID, UnitMeta } from '@services/models/scripting.models';
import { DEFAULT_SHOT } from '@services/models/scripting.models';
import { NARRATOR_EXT, THOUGHT_EXT } from '@services/models/scripting.models';
import { LanguageKey } from '@shared/language/language.models';

import { BlockIds, BlockTypeDef, ChoiceDef, ScriptMetrics } from './scripting.models';
import { ScriptPresetDef } from './scripting.models';
import { ScriptScene, ScriptSource, SourceParagraph } from './scripting.models';

export const SCRIPT_PRESETS: ScriptPresetDef[] = [
  {
    id: 'audiobook',
    icon: 'mic',
    labelKey: 'scripting.preset.audiobook',
    shortKey: 'scripting.preset.audiobook.short',
    blurbKey: 'scripting.preset.audiobook.blurb',
  },
  {
    id: 'film',
    icon: 'film',
    labelKey: 'scripting.preset.film',
    shortKey: 'scripting.preset.film.short',
    blurbKey: 'scripting.preset.film.blurb',
  },
  {
    id: 'storybook',
    icon: 'image',
    labelKey: 'scripting.preset.storybook',
    shortKey: 'scripting.preset.storybook.short',
    blurbKey: 'scripting.preset.storybook.blurb',
  },
];

function blockTypeDef(
  type: BlockType,
  icon: string,
  text: boolean,
  who: boolean,
): [BlockType, BlockTypeDef] {
  return [
    type,
    {
      type,
      icon,
      text,
      who,
      labelKey: `scripting.type.${type}`,
      hintKey: `scripting.type.${type}.hint`,
    },
  ];
}

export const BLOCK_TYPES: Record<BlockType, BlockTypeDef> = Object.fromEntries([
  blockTypeDef('heading', 'list', true, false),
  blockTypeDef('narration', 'book', true, false),
  blockTypeDef('dialogue', 'users', true, true),
  blockTypeDef('pause', 'pause', false, false),
  blockTypeDef('note', 'info', true, false),
  blockTypeDef('scene', 'frames', false, false),
  blockTypeDef('action', 'film', true, false),
  blockTypeDef('shot', 'eye', true, false),
  blockTypeDef('sfx', 'music', true, false),
]) as Record<BlockType, BlockTypeDef>;

export const NEXT_BLOCK_TYPE: Record<BlockType, BlockType> = {
  heading: 'narration',
  narration: 'narration',
  dialogue: 'action',
  pause: 'narration',
  note: 'action',
  scene: 'action',
  action: 'action',
  shot: 'action',
  sfx: 'action',
};

export const SCREENPLAY_NEXT_BLOCK_TYPE: Record<BlockType, BlockType> = {
  ...NEXT_BLOCK_TYPE,
  narration: 'action',
  dialogue: 'dialogue',
  scene: 'shot',
};

export const SPOKEN_TYPES: BlockType[] = ['heading', 'narration', 'dialogue', 'action'];

export const SPEECH_TYPES: BlockType[] = ['narration', 'dialogue'];

function choice(value: string, labelKey: LanguageKey): ChoiceDef {
  return { value, labelKey };
}

export const SHOT_SIZES: ChoiceDef[] = [
  choice(DEFAULT_SHOT, 'scripting.shot.wide'),
  choice('MEDIUM', 'scripting.shot.medium'),
  choice('CLOSE-UP', 'scripting.shot.close'),
  choice('EXTREME CLOSE-UP', 'scripting.shot.detail'),
  choice('OVER THE SHOULDER', 'scripting.shot.shoulder'),
  choice('POV', 'scripting.shot.pov'),
  choice('HIGH ANGLE', 'scripting.shot.high'),
  choice('LOW ANGLE', 'scripting.shot.low'),
  choice('INSERT', 'scripting.shot.insert'),
];

export const DIALOGUE_EXTS: ChoiceDef[] = [
  choice('', 'scripting.ext.none'),
  choice(NARRATOR_EXT, 'scripting.ext.vo'),
  choice('O.S.', 'scripting.ext.os'),
  choice(THOUGHT_EXT, 'scripting.ext.think'),
];

export const SCENE_TIMES: string[] = ['DAWN', 'MORNING', 'NOON', 'AFTERNOON', 'SUNSET', 'NIGHT'];

export const DEFAULT_SCENE_TIME = 'MORNING';

export const DEFAULT_PAUSE_MS = 800;

export const MAX_PAUSE_MS = 30000;

export const SPEECH_WORDS_PER_SECOND = 2.5;

export const UNKNOWN_SPEAKER = '?';

export const DEFAULT_CHAPTER_MAX = 99;

const NUMBER_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
];

export function presetDef(preset: ScriptPreset): ScriptPresetDef {
  return SCRIPT_PRESETS.find((item) => item.id === preset) ?? SCRIPT_PRESETS[0];
}

export function numberWord(value: number): string {
  return NUMBER_WORDS[value] ?? String(value);
}

export function headingText(no: number, title: string): string {
  return `Chapter ${numberWord(no)}.${title ? ` ${title}.` : ''}`;
}

export function makeBlock(
  ids: BlockIds,
  type: BlockType,
  overrides: Partial<ScriptBlock> = {},
): ScriptBlock {
  ids.seq += 1;
  return {
    id: `B${ids.seq}`,
    type,
    text: '',
    who: '',
    paren: '',
    ms: 0,
    loc: '',
    time: DEFAULT_SCENE_TIME,
    shot: DEFAULT_SHOT,
    ext: '',
    ref: null,
    beat: '',
    refs: [],
    chars: [],
    ...overrides,
  };
}

export function placeholderMeta(words: number): UnitMeta {
  return { blocks: Math.max(8, Math.round(words / 38)), words };
}

export function replaceUnit(script: Script, unit: ScriptUnit): Script {
  return { ...script, units: script.units.map((item) => (item.id === unit.id ? unit : item)) };
}

export function nextChapterRange(
  current: ChapterRange | null,
  index: 0 | 1,
  raw: number,
  max: number,
): ChapterRange {
  const base: ChapterRange = current ?? [1, 1];
  const value = Math.max(1, Math.min(max, Math.trunc(raw) || base[index]));
  const next: ChapterRange = [base[0], base[1]];
  next[index] = value;
  if (next[0] > next[1]) {
    next[index === 0 ? 1 : 0] = value;
  }
  return next;
}

export function nextUnitChapters(script: Script, novelChapters: number): ChapterRange | null {
  const last = script.units[script.units.length - 1];
  if (!last?.chs) {
    return null;
  }
  const from = Math.min(last.chs[1] + 1, novelChapters || last.chs[1] + 1);
  return [from, from];
}

export function makeSource(list: SourceParagraph[]): ScriptSource {
  const map: Record<string, string> = {};
  for (const paragraph of list) {
    map[paragraph.id] = paragraph.text;
  }
  return { list, map };
}

export function paragraphNumber(ref: string): number {
  return parseInt(ref.split('.')[1] ?? '', 10);
}

export function paragraphChapter(ref: string): number {
  return parseInt(ref.split('.')[0] ?? '', 10);
}

export function isScreenplay(config: Pick<ScriptConfig, 'types'>): boolean {
  return config.types.includes('scene');
}

export function hasSpeaker(config: ScriptConfig, type: BlockType): boolean {
  if (type === 'dialogue') {
    return config.speakers;
  }
  return type === 'narration' && isScreenplay(config);
}

export function firstSpeaker(cast: CastMember[]): string {
  return cast.find((member) => member.kind !== 'narrator')?.id ?? '';
}

export function speakerOf(cast: CastMember[], id: string): CastMember | undefined {
  return cast.find((member) => member.id === id);
}

export function scenesOf(blocks: ScriptBlock[] | null): ScriptScene[] {
  const list = blocks ?? [];
  const scenes: ScriptScene[] = [];
  list.forEach((block, index) => {
    if (block.type === 'scene') {
      scenes.push({ block, index, no: scenes.length + 1, end: list.length, body: [] });
    }
  });
  return scenes.map((scene, position) => {
    const end = position + 1 < scenes.length ? scenes[position + 1].index : list.length;
    return { ...scene, end, body: list.slice(scene.index + 1, end) };
  });
}

function addTo(record: Record<string, number>, key: string, amount: number): void {
  record[key] = (record[key] ?? 0) + amount;
}

function speakerKey(block: ScriptBlock, narrator: string): string {
  if (block.type === 'dialogue') {
    return block.who || UNKNOWN_SPEAKER;
  }
  return block.type === 'narration' || block.type === 'heading' ? narrator : '';
}

export function metricsOf(cast: CastMember[], blocks: ScriptBlock[] | null): ScriptMetrics {
  const metrics: ScriptMetrics = {
    blocks: 0,
    words: 0,
    pause: 0,
    scenes: 0,
    lines: 0,
    secs: 0,
    byWho: {},
    byType: {},
  };
  const narrator = cast.find((member) => member.kind === 'narrator')?.id ?? NARRATOR_ID;
  for (const block of blocks ?? []) {
    metrics.blocks += 1;
    metrics.byType[block.type] = (metrics.byType[block.type] ?? 0) + 1;
    metrics.pause += block.type === 'pause' ? block.ms / 1000 : 0;
    metrics.scenes += block.type === 'scene' ? 1 : 0;
    metrics.lines += block.type === 'dialogue' ? 1 : 0;
    if (SPOKEN_TYPES.includes(block.type)) {
      const words = countWords(block.text);
      metrics.words += words;
      const key = speakerKey(block, narrator);
      if (key) {
        addTo(metrics.byWho, key, words);
      }
    }
  }
  metrics.secs = metrics.words / SPEECH_WORDS_PER_SECOND + metrics.pause;
  return metrics;
}

export function hasDefaultFor(config: ScriptConfig, source: ScriptSource | null): boolean {
  return config.types.includes('narration') && source !== null;
}

export function hasContent(unit: ScriptUnit): boolean {
  return (unit.blocks !== null && unit.blocks.length > 0) || unit.meta !== null;
}

export function scriptProgress(script: Script): ProjectModuleState {
  const done = script.units.filter(hasContent).length;
  const total = script.units.length;
  const state = done === total ? 'done' : done > 0 ? 'doing' : 'idle';
  return { id: 'scripting', state, done, total, note: `${done}/${total} ${script.cfg.unit}s` };
}
