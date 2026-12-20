import { ChapterMatch, InspectStatus, InspectStep } from '@services/models/novel.models';
import { NovelError, NovelLang, SearchHit, TargetLang } from '@services/models/novel.models';
export type TranslationStatus = 'none' | 'queued' | 'running' | 'done';

export type AnalysisStatus = 'none' | 'done' | 'stale' | 'running';

export interface InspectCheck {
  step: InspectStep;
  status: InspectStatus;
  detail?: string;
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

export type FracState = '' | 'is-part' | 'is-full';

export type NovelScreen = 'chapters' | 'reading';

export type ReaderMode = 'read' | 'write';

export type ReaderLang = 'src' | TargetLang;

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

export type WriteFlusher = () => Promise<void>;

export type WriteState = 'idle' | 'dirty' | 'saving' | 'saved' | 'failed';

export type ParagraphSaveResult = 'saved' | 'empty' | 'unchanged' | 'idle';

export interface VersionMatch {
  version: ReaderLang;
  chapters: ChapterMatch[];
  count: number;
}

export type SearchFilter = 'all' | ReaderLang;

export interface SearchState {
  query: string;
  replacement: string;
  replacing: boolean;
  filter: SearchFilter;
  loading: boolean;
  error: NovelError | null;
  results: VersionMatch[];
}

export interface ReplaceSpec {
  query: string;
  replacement: string;
}

export interface ReplaceOutcome {
  replaced: number;
  skipped: number;
}

export interface ReplacePlan {
  title: string | null;
  passages: SearchHit[];
  outcome: ReplaceOutcome;
}

export interface SearchSnippet {
  before: string;
  match: string;
  after: string;
}
