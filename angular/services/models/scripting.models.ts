import { ChapterRow, ChapterTranslation, KnowledgeEntity } from './novel.models';
import { KnowledgeEvidence, NovelKnowledge, NovelTranslation, TargetLang } from './novel.models';
import { ProjectSummary, ProjectTemplateId } from './project.models';

export type ScriptPreset = 'audiobook' | 'film' | 'storybook' | 'free';

export type ScriptUnitKind = 'chapter' | 'episode' | 'section';

export type BlockType =
  'heading' | 'narration' | 'dialogue' | 'pause' | 'note' | 'scene' | 'action' | 'shot' | 'sfx';

export type CastKind = 'narrator' | 'kb' | 'extra';

export type CastAddResult = 'added' | 'empty' | 'duplicate';

export type SpeakerClass = 'spk-n' | 'spk-x' | `spk-${number}`;

export const NARRATOR_ID = 'narr';

export const DEFAULT_SHOT = 'WIDE';
export const NARRATOR_EXT = 'V.O.';
export const THOUGHT_EXT = 'THINK';

export const KB_TYPE_CHARACTER = 'character';
export const KB_TYPE_LOCATION = 'location';
export const KB_TYPE_ORGANIZATION = 'organization';

export interface ScriptConfig {
  preset: ScriptPreset;
  unit: ScriptUnitKind;
  types: BlockType[];
  layout: 'page';
  source: boolean;
  speakers: boolean;
  ranges: boolean;
  freeUnits: boolean;
}

export interface ScriptBlock {
  id: string;
  type: BlockType;
  text: string;
  who: string;
  paren: string;
  ms: number;
  loc: string;
  time: string;
  shot: string;
  ext: string;
  ref: string | null;
  beat: string;
  refs: string[];
  chars: string[];
}

export interface UnitMeta {
  blocks: number;
  words: number;
}

export type ChapterRange = [number, number];

export interface ScriptUnit {
  id: string;
  chapterId: string | null;
  no: number;
  ch: number | null;
  chs: ChapterRange | null;
  title: string;
  blocks: ScriptBlock[] | null;
  meta: UnitMeta | null;
  updated: string;
}

export interface CastMember {
  id: string;
  name: string;
  kind: CastKind;
  c: number;
}

export interface CastCandidate {
  id: string;
  name: string;
}

export interface Script {
  cfg: ScriptConfig;
  choose: boolean;
  cast: CastMember[];
  units: ScriptUnit[];
  seq: number;
  useq: number;
}

export interface KbCharacter {
  id: string;
  name: string;
  refs: string[];
}

export interface KbPlace {
  id: string;
  name: string;
  refs: string[];
}

export interface KbSnapshot {
  analyzed: number[];
  characters: KbCharacter[];
  places: KbPlace[];
}

export interface ScriptView {
  unit: string | null;
  sel: string | null;
  focus: string | null;
  goto: string | null;
}

export interface ViewFocus {
  focus: string | null;
  goto: string | null;
}

export interface ScriptChange {
  script: Script;
  view: Partial<ScriptView>;
}

export interface DerivedChapter {
  id: string;
  seq: number;
  title: string;
}

export interface ChapterListInput {
  rows: ChapterRow[];
  translation: NovelTranslation | null;
}

export interface ChapterTitleInput {
  seq: number;
  hasNovel: boolean;
  translated: boolean;
  translatedTitle: string | null;
  originalTitle: string | null;
}

export type WireUnit =
  ScriptUnit | Pick<ScriptUnit, 'id' | 'chapterId' | 'blocks' | 'meta' | 'updated'>;

export type WireScript = Omit<Script, 'units'> & { units: WireUnit[] };

const PRESET_CONFIGS: Record<ScriptPreset, ScriptConfig> = {
  audiobook: {
    preset: 'audiobook',
    unit: 'chapter',
    types: ['heading', 'narration', 'dialogue', 'pause', 'note'],
    layout: 'page',
    source: true,
    speakers: true,
    ranges: false,
    freeUnits: false,
  },
  film: {
    preset: 'film',
    unit: 'episode',
    types: ['scene', 'shot', 'action', 'dialogue', 'sfx', 'note'],
    layout: 'page',
    source: false,
    speakers: true,
    ranges: true,
    freeUnits: true,
  },
  storybook: {
    preset: 'storybook',
    unit: 'episode',
    types: ['scene', 'shot', 'action', 'narration', 'dialogue', 'sfx', 'note'],
    layout: 'page',
    source: false,
    speakers: true,
    ranges: false,
    freeUnits: true,
  },
  free: {
    preset: 'free',
    unit: 'section',
    types: ['heading', 'narration', 'dialogue', 'pause', 'note', 'scene', 'action', 'shot', 'sfx'],
    layout: 'page',
    source: false,
    speakers: true,
    ranges: false,
    freeUnits: true,
  },
};

const TEMPLATE_PRESETS: Record<ProjectTemplateId, ScriptPreset | null> = {
  audiobook: 'audiobook',
  filmseries: 'film',
  blank: 'free',
};

export function presetOfTemplate(template: ProjectTemplateId): ScriptPreset | null {
  return TEMPLATE_PRESETS[template];
}

export function configOf(preset: ScriptPreset): ScriptConfig {
  return { ...PRESET_CONFIGS[preset], types: [...PRESET_CONFIGS[preset].types] };
}

export function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function newScript(preset: ScriptPreset, overrides: Partial<Script> = {}): Script {
  return {
    cfg: configOf(preset),
    choose: false,
    cast: [],
    units: [],
    seq: 0,
    useq: 0,
    ...overrides,
  };
}

export function makeUnit(script: Script, overrides: Partial<ScriptUnit> = {}): ScriptUnit {
  const useq = script.useq + 1;
  return {
    id: `U${pad2(useq)}`,
    chapterId: null,
    no: useq,
    ch: null,
    chs: null,
    title: '',
    blocks: null,
    meta: null,
    updated: '',
    ...overrides,
  };
}

export function appendUnit(script: Script, overrides: Partial<ScriptUnit> = {}): Script {
  const unit = makeUnit(script, overrides);
  return { ...script, units: [...script.units, unit], useq: script.useq + 1 };
}

export function hasFreeUnits(preset: ScriptPreset): boolean {
  return PRESET_CONFIGS[preset].freeUnits;
}

export function initialScript(project: ProjectSummary): Script {
  const preset = presetOfTemplate(project.template);
  const base = newScript(preset ?? 'audiobook', { choose: preset === null });
  return preset !== null && hasFreeUnits(preset) ? appendUnit(base) : base;
}

export function findUnit(script: Script, unitId: string | null): ScriptUnit | undefined {
  return script.units.find((unit) => unit.id === unitId);
}

export function activeUnit(script: Script, unitId: string | null): ScriptUnit | null {
  return findUnit(script, unitId) ?? script.units[0] ?? null;
}

export function chaptersOf(unit: Pick<ScriptUnit, 'ch' | 'chs'>): number[] {
  if (unit.chs) {
    const [from, to] = unit.chs;
    return Array.from({ length: to - from + 1 }, (_, index) => from + index);
  }
  return unit.ch ? [unit.ch] : [];
}

export function emptyView(): ScriptView {
  return {
    unit: null,
    sel: null,
    focus: null,
    goto: null,
  };
}

export function usesTranslation(project: ProjectSummary): boolean {
  return project.srcKind === 'translation';
}

export function targetOf(project: ProjectSummary): TargetLang {
  return project.srcLang === 'EN' ? 'EN' : 'VI';
}

export function knowledgeLangOf(project: ProjectSummary): TargetLang | 'src' {
  return usesTranslation(project) ? targetOf(project) : 'src';
}

export function chapterTitleOf(input: ChapterTitleInput): string {
  if (!input.hasNovel) {
    return `Chapter ${input.seq}`;
  }
  const translated = input.translated ? input.translatedTitle : null;
  return translated || input.originalTitle || `Chapter ${input.seq}`;
}

export function isTranslatedChapter(chapter: ChapterTranslation | undefined): boolean {
  return !!chapter && (!!chapter.title || Object.keys(chapter.passages).length > 0);
}

function derivedChapter(row: ChapterRow, translation: NovelTranslation | null): DerivedChapter {
  return {
    id: row.id,
    seq: row.seq,
    title: chapterTitleOf({
      seq: row.seq,
      hasNovel: true,
      translated: translation !== null,
      translatedTitle: translation?.chapters[row.id]?.title || null,
      originalTitle: row.title || null,
    }),
  };
}

function bySeq(first: ChapterRow, second: ChapterRow): number {
  return first.seq - second.seq;
}

export function derivedChapters(input: ChapterListInput): DerivedChapter[] {
  const { translation } = input;
  const rows = translation
    ? input.rows.filter((row) => isTranslatedChapter(translation.chapters[row.id]))
    : input.rows;
  return [...rows].sort(bySeq).map((row) => derivedChapter(row, translation));
}

export function derivesChapters(script: Pick<Script, 'cfg' | 'choose'>): boolean {
  return script.cfg.preset === 'audiobook' && !script.choose;
}

function chapterUnit(stored: ScriptUnit | undefined, chapter: DerivedChapter): ScriptUnit {
  return {
    id: chapter.id,
    chapterId: chapter.id,
    no: chapter.seq,
    ch: chapter.seq,
    chs: null,
    title: chapter.title,
    blocks: stored?.blocks ?? null,
    meta: stored?.meta ?? null,
    updated: stored?.updated ?? '',
  };
}

export function withChapterUnits(stored: Script, chapters: DerivedChapter[]): Script {
  if (!derivesChapters(stored)) {
    return { ...stored, units: stored.units.filter((unit) => unit.chapterId === null) };
  }
  const content = new Map<string, ScriptUnit>();
  for (const unit of stored.units) {
    if (unit.chapterId !== null) {
      content.set(unit.chapterId, unit);
    }
  }
  return {
    ...stored,
    units: chapters.map((chapter) => chapterUnit(content.get(chapter.id), chapter)),
  };
}

function hasStoredContent(unit: ScriptUnit): boolean {
  return unit.chapterId === null || unit.blocks !== null || unit.meta !== null;
}

function storedUnit(unit: ScriptUnit): ScriptUnit {
  return unit.chapterId === null ? unit : { ...unit, no: 0, ch: null, chs: null, title: '' };
}

function hiddenUnits(previous: Script, next: Script): ScriptUnit[] {
  if (!derivesChapters(previous) || !derivesChapters(next)) {
    return [];
  }
  const shown = new Set(next.units.map((unit) => unit.id));
  return previous.units.filter((unit) => unit.chapterId !== null && !shown.has(unit.id));
}

export function storedScript(previous: Script, next: Script): Script {
  const kept = next.units.filter(hasStoredContent).map(storedUnit);
  return { ...next, units: [...kept, ...hiddenUnits(previous, next)] };
}

export function normalizedBlock(block: ScriptBlock): ScriptBlock {
  return {
    ...block,
    shot: block.shot ?? DEFAULT_SHOT,
    ext: block.ext ?? '',
  };
}

function normalizedUnit(unit: ScriptUnit): ScriptUnit {
  return {
    ...unit,
    chapterId: unit.chapterId ?? null,
    blocks: unit.blocks?.map(normalizedBlock) ?? null,
  };
}

export function normalizedScript(script: Script): Script {
  return {
    ...script,
    units: script.units.map(normalizedUnit),
  };
}

export type BlockIdMap = ReadonlyMap<string, string>;

export function savedIdMap(sent: ScriptUnit, saved: ScriptUnit): BlockIdMap {
  const ids = new Map<string, string>();
  const before = sent.blocks ?? [];
  const after = saved.blocks ?? [];
  if (before.length === after.length) {
    before.forEach((block, index) => {
      if (block.id !== after[index].id) {
        ids.set(block.id, after[index].id);
      }
    });
  }
  return ids;
}

function idNumber(id: string): number {
  return Number(/\d+$/.exec(id)?.[0] ?? 0);
}

function highestId(unit: ScriptUnit): number {
  return Math.max(0, ...(unit.blocks ?? []).map((block) => idNumber(block.id)));
}

function remappedBlocks(blocks: ScriptBlock[] | null, ids: BlockIdMap): ScriptBlock[] | null {
  return blocks?.map((block) => ({ ...block, id: ids.get(block.id) ?? block.id })) ?? null;
}

export function withSavedUnit(script: Script, saved: ScriptUnit, ids: BlockIdMap): Script {
  const units = script.units.map((unit) =>
    unit.id === saved.id
      ? { ...unit, blocks: remappedBlocks(unit.blocks, ids), updated: saved.updated }
      : unit,
  );
  return { ...script, units, seq: Math.max(script.seq, highestId(saved)) };
}

export function remappedView(view: ScriptView, ids: BlockIdMap): Partial<ScriptView> {
  const patch: Partial<ScriptView> = {};
  for (const key of ['sel', 'focus', 'goto'] as const) {
    const current = view[key];
    const next = current === null ? undefined : ids.get(current);
    if (next !== undefined) {
      patch[key] = next;
    }
  }
  return patch;
}

export function wireUnit(unit: ScriptUnit): WireUnit {
  if (unit.chapterId === null) {
    return unit;
  }
  return {
    id: unit.id,
    chapterId: unit.chapterId,
    blocks: unit.blocks,
    meta: unit.meta,
    updated: unit.updated,
  };
}

export function wireScript(script: Script): WireScript {
  return { ...script, units: script.units.map(wireUnit) };
}

export function countWords(text: string | null | undefined): number {
  const trimmed = String(text ?? '').trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function findBlock(
  unit: ScriptUnit | null | undefined,
  id: string | null,
): ScriptBlock | undefined {
  return unit?.blocks?.find((block) => block.id === id);
}

export function speakerClass(member: CastMember | undefined): SpeakerClass {
  if (!member) {
    return 'spk-x';
  }
  return member.kind === 'narrator' ? 'spk-n' : `spk-${member.c % 6}`;
}

export function narratorMember(): CastMember {
  return { id: NARRATOR_ID, name: 'Narrator', kind: 'narrator', c: -1 };
}

function hasNarrator(preset: ScriptPreset): boolean {
  return PRESET_CONFIGS[preset].types.includes('narration');
}

export function kbCharactersOf(kb: KbSnapshot | null): KbCharacter[] {
  return kb?.characters ?? [];
}

export function castFor(script: Script): CastMember[] {
  const narrator = hasNarrator(script.cfg.preset) ? [narratorMember()] : [];
  return [...narrator, ...script.cast];
}

function sameName(first: string, second: string): boolean {
  return first.trim().toLowerCase() === second.trim().toLowerCase();
}

function nextColor(cast: CastMember[]): number {
  return cast.reduce((max, member) => Math.max(max, member.c), -1) + 1;
}

function withCast(script: Script, cast: CastMember[]): Script {
  return { ...script, cast };
}

export interface CastImportResult {
  script: Script;
  added: number;
}

export function importKbCast(script: Script, kb: KbSnapshot | null): CastImportResult {
  const cast = [...script.cast];
  let added = 0;
  for (const character of kbCharactersOf(kb)) {
    const taken = cast.some(
      (member) => member.id === character.id || sameName(member.name, character.name),
    );
    if (!taken && character.name.trim()) {
      cast.push({ id: character.id, name: character.name.trim(), kind: 'kb', c: nextColor(cast) });
      added += 1;
    }
  }
  return { script: withCast(script, cast), added };
}

function refOf(evidence: KnowledgeEvidence): string {
  return `${evidence.chapter}.${evidence.p}`;
}

function refsOf(entity: KnowledgeEntity): string[] {
  return [...new Set(entity.ev.map(refOf))];
}

function isDuplicate(entity: KnowledgeEntity, all: KnowledgeEntity[]): boolean {
  return all.some(
    (other) =>
      other !== entity &&
      other.type === entity.type &&
      other.name.length > entity.name.length &&
      other.name.includes(entity.name),
  );
}

function entitiesOf(knowledge: NovelKnowledge, type: string): KnowledgeEntity[] {
  const all: KnowledgeEntity[] = [];
  for (const item of knowledge.items) {
    if (item.kind === 'entity' && item.type === type) {
      all.push(item);
    }
  }
  return all.filter((entity) => !isDuplicate(entity, all));
}

function placesOf(knowledge: NovelKnowledge): KbPlace[] {
  const places: KbPlace[] = [];
  for (const type of [KB_TYPE_LOCATION, KB_TYPE_ORGANIZATION]) {
    for (const entity of entitiesOf(knowledge, type)) {
      places.push({
        id: entity.id,
        name: entity.name,
        refs: refsOf(entity),
      });
    }
  }
  return places;
}

export function kbSnapshotOf(knowledge: NovelKnowledge): KbSnapshot {
  const characters: KbCharacter[] = entitiesOf(knowledge, KB_TYPE_CHARACTER).map((entity) => ({
    id: entity.id,
    name: entity.name,
    refs: refsOf(entity),
  }));
  return {
    analyzed: Object.keys(knowledge.analyzed)
      .map(Number)
      .sort((a, b) => a - b),
    characters,
    places: placesOf(knowledge),
  };
}

export function castAddResult(cast: CastMember[], name: string): CastAddResult {
  const clean = name.trim();
  if (!clean) {
    return 'empty';
  }
  return cast.some((member) => sameName(member.name, clean)) ? 'duplicate' : 'added';
}

export function addCastMember(
  script: Script,
  name: string,
  id: string,
): { script: Script; result: CastAddResult } {
  const result = castAddResult(script.cast, name);
  if (result !== 'added') {
    return { script, result };
  }
  const member: CastMember = { id, name: name.trim(), kind: 'extra', c: nextColor(script.cast) };
  return { script: withCast(script, [...script.cast, member]), result };
}

export function castCandidatesOf(kb: KbSnapshot | null): CastCandidate[] {
  return kbCharactersOf(kb).map((character) => ({ id: character.id, name: character.name }));
}

export function renameCastMember(script: Script, id: string, name: string): Script {
  const clean = name.trim();
  const cast = script.cast;
  const clash = cast.some((member) => member.id !== id && sameName(member.name, clean));
  if (!clean || clash || !cast.some((member) => member.id === id)) {
    return script;
  }
  return withCast(
    script,
    cast.map((member) => (member.id === id ? { ...member, name: clean } : member)),
  );
}

export function castUsage(script: Script, id: string): number {
  let used = 0;
  for (const unit of script.units) {
    used += (unit.blocks ?? []).filter((block) => block.who === id).length;
  }
  return used;
}

export function removeCastMember(script: Script, id: string): Script {
  const cast = script.cast;
  if (!cast.some((member) => member.id === id) || castUsage(script, id) > 0) {
    return script;
  }
  return withCast(
    script,
    cast.filter((member) => member.id !== id),
  );
}
