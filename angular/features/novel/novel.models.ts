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

export type TranslationStatus = 'none' | 'queued' | 'running' | 'done';

export type AnalysisStatus = 'none' | 'done' | 'stale' | 'running';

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

export interface InspectCheck {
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

export type NovelViewMode = 'grid' | 'list';

export interface NovelFilters {
  tags: string[];
  langs: NovelLang[];
}

export interface TagCount {
  tag: string;
  count: number;
}

export interface LangCount {
  lang: NovelLang;
  count: number;
}

export interface NovelProgress {
  translated: number;
  analyzed: number;
  total: number;
}

export interface NovelTotals {
  novels: number;
  chapters: number;
  words: number;
  translated: number;
  analyzed: number;
}

export type TagCheck = 'ok' | 'empty' | 'duplicate' | 'limit';

export type TagAddResult = 'added' | 'empty' | 'duplicate' | 'limit' | 'missing';

export type NovelField = 'title' | 'name' | 'author' | 'lang' | 'description';

export interface NovelFormValue {
  title: string;
  name: string;
  author: string;
  lang: NovelLang;
  description: string;
  tags: string;
}

export interface CoverEntry {
  updatedAt: string;
  url: string | null;
}

export type FracState = '' | 'is-part' | 'is-full';

export type NovelScreen = 'chapters' | 'reading';

export type ReaderMode = 'read' | 'write';

export type TargetLang = 'EN' | 'VI';

export type ReaderLang = 'src' | TargetLang;

export type KnowledgeLang = 'src' | TargetLang;

export type ReaderLayout = 'single' | 'parallel';

export interface ReaderView {
  lang: ReaderLang;
  layout: ReaderLayout;
}

export type ReaderFont = 'serif' | 'sans' | 'mono';

export type ReaderPaper = 'default' | 'sepia';

export interface ReaderPrefs {
  font: ReaderFont;
  size: number;
  lh: number;
  width: number;
  paper: ReaderPaper;
  nums: boolean;
  justify: boolean;
  freeze: boolean;
}

export type ReaderFlag = 'nums' | 'justify' | 'freeze';

export type WriteSaver = (texts: string[]) => Promise<ParagraphSaveResult>;

export type WriteState = 'idle' | 'dirty' | 'saving' | 'saved' | 'failed';

export type ParagraphSaveResult = 'saved' | 'empty' | 'unchanged' | 'idle';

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

export interface VersionMatch {
  version: ReaderLang;
  chapters: ChapterMatch[];
  count: number;
}

export type SearchFilter = 'all' | ReaderLang;

export interface SearchState {
  query: string;
  filter: SearchFilter;
  loading: boolean;
  error: NovelError | null;
  results: VersionMatch[];
}

export interface SearchSnippet {
  before: string;
  match: string;
  after: string;
}
