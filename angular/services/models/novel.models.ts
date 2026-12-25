import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';
import { isRecord } from '@shared/utils/guards';

export type NovelLang = 'EN' | 'VI' | 'ZH' | 'JA' | 'KO';

export type NovelOrigin = 'created' | 'imported';

export interface NovelSummary {
  id: number;
  title: string;
  name: string;
  author: string;
  lang: NovelLang;
  description: string;
  origin: NovelOrigin;
  createdAt: string;
  updatedAt: string;
  chapterCount: number;
  wordCount: number;
  translated: Partial<Record<TargetLang, number>>;
  analyzed: Partial<Record<KnowledgeLang, number>>;
  tags: string[];
}

export interface NovelInput {
  title: string;
  name: string;
  author: string;
  lang: NovelLang;
  description: string;
  tags: string[];
}

export interface NovelPatch {
  title?: string;
  name?: string;
  author?: string;
  lang?: NovelLang;
  description?: string;
  tags?: string[];
}

export interface ChapterRow {
  id: string;
  novelId: number;
  seq: number;
  title: string;
  wordCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ParagraphRow {
  n: number;
  text: string;
  hashcheck: string;
}

export type InspectStep = 'format' | 'open' | 'manifest' | 'chapters' | 'list' | 'cover';

export type InspectStatus = 'running' | 'ok' | 'warn' | 'fail';

export interface InspectEvent {
  step: InspectStep;
  status: InspectStatus;
  detail?: string;
}

export interface PackageSummary {
  title: string;
  name: string;
  author: string;
  lang: NovelLang;
  description: string;
  tags: string[];
  chapterCount: number;
  wordCount: number;
  hasCover: boolean;
  cover: string | null;
}

export interface ExportSummary {
  path: string;
  chapterCount: number;
}

export interface NovelError {
  code: string;
  detail: string;
}

export type TargetLang = 'EN' | 'VI';

export type KnowledgeLang = 'src' | TargetLang;

export interface SearchHit {
  n: number;
  text: string;
}

export interface ChapterMatch {
  chapterId: string;
  seq: number;
  title: string;
  titleMatch: boolean;
  hits: SearchHit[];
}

export type DictEntryType = 'name' | 'place' | 'org' | 'title' | 'term';

export type WarningKind = 'source' | 'dict' | 'note';

export interface DictEntry {
  id: number;
  src: string;
  dst: string;
  type: DictEntryType;
  note: string;
}

export interface TermTranslation {
  id: number;
  dst: string;
  note: string;
}

export interface DictTerm {
  src: string;
  type: DictEntryType;
  excluded: boolean;
  translations: Partial<Record<TargetLang, TermTranslation>>;
}

export interface TermPassage {
  chapterId: string;
  seq: number;
  n: number;
  text: string;
  translation: string;
}

export interface DictDraft {
  src: string;
  dst: string;
  type: DictEntryType;
  note: string;
}

export type DictTermPatch = Partial<Pick<DictDraft, 'src' | 'type'>>;

export type DictTranslationPatch = Partial<Pick<DictDraft, 'dst' | 'note'>>;

export interface PassageTranslation {
  text: string;
  note: string;
}

export interface ChapterTranslation {
  title: string;
  passages: Record<number, PassageTranslation>;
}

export interface TranslationWrite {
  title?: string;
  paragraphs?: string[];
  passages?: SearchHit[];
}

export interface TranslationWarning {
  id: string;
  kind: WarningKind;
  chapterId: string;
  seq: number;
  n: number;
  entryId: number | null;
}

export interface NovelTranslation {
  guidelines: string;
  dict: DictEntry[];
  chapters: Record<string, ChapterTranslation>;
  warnings: TranslationWarning[];
}

export interface DictChange {
  entry: DictEntry;
  flagged: number;
}

export interface WireWarning {
  kind: WarningKind;
  chapterId: string;
  n: number;
  entryId: number | null;
}

export interface WirePassage {
  n: number;
  originalHashcheck: string;
  text: string;
  note: string;
}

export interface WireChapter {
  title: string;
  paragraphs: WirePassage[];
}

export interface WireTranslation {
  guidelines: string;
  dict: DictEntry[];
  chapters: Record<string, WireChapter>;
  warnings: WireWarning[];
}

export type EntityType = string;

export type PredicateKind = 'scalar' | 'relationship';

export type RuleId =
  | 'character_predicate'
  | 'persona_link'
  | 'relation_signature'
  | 'dangling_ref'
  | 'relation_unique'
  | 'entity_duplicate'
  | 'evidence'
  | 'source_stale';

export type Severity = 'error' | 'warning';

export interface KnowledgeEvidence {
  chapter: number;
  p: number;
  q: string;
  verified: boolean;
}

export interface EvidenceRef {
  chapter: number;
  p: number;
  q: string;
}

interface KnowledgeBase {
  id: string;
  ev: KnowledgeEvidence[];
  stale: number[];
}

export interface KnowledgeEntity extends KnowledgeBase {
  kind: 'entity';
  type: EntityType;
  name: string;
  titles: string[];
  aliases: string[];
}

export interface KnowledgeFact extends KnowledgeBase {
  kind: 'fact';
  pred: string;
  subject: string;
  object: string | null;
}

export type KnowledgeItem = KnowledgeEntity | KnowledgeFact;

export type KnowledgeEdit =
  | { k: 'rename'; id: string; name: string }
  | { k: 'retype'; id: string; type: EntityType }
  | { k: 'del'; id: string }
  | { k: 'merge'; sources: string[]; target: string }
  | { k: 'fact'; id: string; pred?: string; subject?: string; object?: string }
  | { k: 'props'; id: string; titles?: string[]; aliases?: string[] }
  | { k: 'evidence'; id: string; add?: EvidenceRef[]; remove?: EvidenceRef[] }
  | {
      k: 'add_entity';
      ref: string;
      type: EntityType;
      name: string;
      titles?: string[];
      aliases?: string[];
      ev: EvidenceRef[];
    }
  | {
      k: 'add_fact';
      ref: string;
      pred: string;
      subject: string;
      object?: string;
      ev: EvidenceRef[];
    }
  | { k: 'character'; persona: string };

export interface AnalyzedChapter {
  at: string;
  entities: number;
  facts: number;
  stale: boolean;
}

export interface OntologyTypeView {
  key: EntityType;
  abstract: boolean;
  properties: string[];
}

export interface OntologyPredicateView {
  key: string;
  kind: PredicateKind;
  domain: EntityType[];
  range: EntityType[];
  limit: boolean;
}

export interface OntologyRuleView {
  id: string;
  severity: Severity;
}

export interface OntologyView {
  version: number;
  yaml: string;
  types: OntologyTypeView[];
  predicates: OntologyPredicateView[];
  rules: OntologyRuleView[];
}

export interface WireKnowledge {
  lang: KnowledgeLang;
  ontology: OntologyView;
  items: KnowledgeItem[];
  analyzed: Record<number, AnalyzedChapter>;
}

export interface NovelKnowledge {
  lang: KnowledgeLang;
  items: KnowledgeItem[];
  analyzed: Record<number, AnalyzedChapter>;
}

export interface KnowledgeEditResult {
  knowledge: WireKnowledge;
  remap: Record<string, string>;
}

export function displayName(novel: Pick<NovelSummary, 'name' | 'title'>): string {
  const name = novel.name.trim();
  return name ? name : novel.title;
}

export function hasCustomName(novel: Pick<NovelSummary, 'name' | 'title'>): boolean {
  return displayName(novel) !== novel.title;
}

function countOf<K extends string>(counts: Partial<Record<K, number>>, key?: K): number {
  if (key !== undefined) {
    return counts[key] ?? 0;
  }
  let best = 0;
  for (const value of Object.values<number | undefined>(counts)) {
    best = Math.max(best, value ?? 0);
  }
  return best;
}

export function translatedOf(novel: NovelSummary, target?: TargetLang): number {
  return countOf(novel.translated, target);
}

export function analyzedOf(novel: NovelSummary, lang?: KnowledgeLang): number {
  return countOf(novel.analyzed, lang);
}

function isNovelError(value: unknown): value is NovelError {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value['code'] === 'string' && typeof value['detail'] === 'string';
}

export function toNovelError(error: unknown): NovelError {
  const payload = error instanceof DesktopIpcError ? error.cause : error;
  if (isNovelError(payload)) {
    return payload;
  }
  return { code: 'unknown', detail: String(payload) };
}

export function fromWireChapter(wire: WireChapter): ChapterTranslation {
  const passages: Record<number, { text: string; note: string }> = {};
  for (const paragraph of wire.paragraphs) {
    passages[paragraph.n] = { text: paragraph.text, note: paragraph.note };
  }
  return { title: wire.title, passages };
}

export function fromWireWarnings(
  list: WireWarning[],
  chapters: ChapterRow[],
): TranslationWarning[] {
  const out: TranslationWarning[] = [];
  for (const warning of list) {
    const chapter = chapters.find((item) => item.id === warning.chapterId);
    out.push({
      id: `${warning.kind}:${warning.chapterId}:${warning.n}:${warning.entryId ?? 0}`,
      kind: warning.kind,
      chapterId: warning.chapterId,
      seq: chapter?.seq ?? 0,
      n: warning.n,
      entryId: warning.entryId,
    });
  }
  return out;
}

export function fromWireTranslation(
  wire: WireTranslation,
  chapters: ChapterRow[],
): NovelTranslation {
  const translated: Record<string, ChapterTranslation> = {};
  for (const [chapterId, chapter] of Object.entries(wire.chapters)) {
    translated[chapterId] = fromWireChapter(chapter);
  }
  return {
    guidelines: wire.guidelines,
    dict: wire.dict,
    chapters: translated,
    warnings: fromWireWarnings(wire.warnings, chapters),
  };
}

export interface NovelTotals {
  novels: number;
  chapters: number;
  words: number;
  translated: number;
  analyzed: number;
}

export interface CoverEntry {
  updatedAt: string;
  url: string | null;
}

export const RECENT_LIMIT = 3;

const CHAPTER_TAG_PREFIX = 'Ch.';
const CHAPTER_RANGE_JOIN = '–';

export function compareNewestFirst(a: NovelSummary, b: NovelSummary): number {
  return b.id - a.id;
}

export function compareUpdatedDesc(a: NovelSummary, b: NovelSummary): number {
  return b.updatedAt.localeCompare(a.updatedAt);
}

export function novelTotals(novels: NovelSummary[]): NovelTotals {
  const totals: NovelTotals = {
    novels: novels.length,
    chapters: 0,
    words: 0,
    translated: 0,
    analyzed: 0,
  };
  for (const novel of novels) {
    totals.chapters += novel.chapterCount;
    totals.words += novel.wordCount;
    totals.translated += translatedOf(novel);
    totals.analyzed += analyzedOf(novel);
  }
  return totals;
}

export function recentNovels(novels: NovelSummary[], limit: number): NovelSummary[] {
  return [...novels].sort(compareUpdatedDesc).slice(0, limit);
}

export function insertChapter(rows: ChapterRow[], added: ChapterRow): ChapterRow[] {
  const shifted = rows.map((row) => (row.seq >= added.seq ? { ...row, seq: row.seq + 1 } : row));
  return [...shifted, added].sort((a, b) => a.seq - b.seq);
}

export function clampRowSeq(value: number, rows: ChapterRow[]): number {
  if (rows.length === 0) {
    return 1;
  }
  const first = rows[0].seq;
  const last = rows[rows.length - 1].seq;
  return Math.min(last, Math.max(first, Math.round(value) || first));
}

export function sumRowWords(rows: ChapterRow[]): number {
  return rows.reduce(addRowWords, 0);
}

export function isRowInRange(row: ChapterRow, fromSeq: number, toSeq: number): boolean {
  const low = Math.min(fromSeq, toSeq);
  const high = Math.max(fromSeq, toSeq);
  return row.seq >= low && row.seq <= high;
}

export function chapterTag(row: ChapterRow): string {
  return `${CHAPTER_TAG_PREFIX}${row.seq}`;
}

export function chapterBatchLabel(batch: ChapterRow[]): string {
  const first = batch[0];
  const last = batch[batch.length - 1];
  return first.seq === last.seq
    ? chapterTag(first)
    : `${chapterTag(first)}${CHAPTER_RANGE_JOIN}${last.seq}`;
}

function addRowWords(total: number, row: ChapterRow): number {
  return total + row.wordCount;
}

export const TARGET_LANGS: TargetLang[] = ['VI', 'EN'];

export function targetsOf(source: NovelLang | undefined): TargetLang[] {
  return TARGET_LANGS.filter((lang) => lang !== source);
}

export function emptyTranslation(): NovelTranslation {
  return { guidelines: '', dict: [], chapters: {}, warnings: [] };
}

export function translatedCount(translation: NovelTranslation): number {
  return Object.keys(translation.chapters).length;
}

export function termDraft(term: DictTerm, target: TargetLang): DictDraft {
  const { dst, note } = term.translations[target] ?? { dst: '', note: '' };
  return { src: term.src, dst, type: term.type, note };
}

export function termId(term: DictTerm): number {
  return Object.values(term.translations)[0].id;
}

export const EMPTY_KNOWLEDGE: NovelKnowledge = { lang: 'src', items: [], analyzed: {} };

export function defaultKnowledgeLang(source: NovelLang | undefined): KnowledgeLang {
  if (source === 'VI') {
    return 'src';
  }
  const targets = targetsOf(source);
  return targets.includes('VI') ? 'VI' : (targets[0] ?? 'src');
}

export function knowledgeLangsOf(source: NovelLang | undefined): KnowledgeLang[] {
  return ['src', ...targetsOf(source)];
}

export function defaultTargetOf(source: NovelLang | undefined): TargetLang {
  return targetsOf(source)[0] ?? 'VI';
}
