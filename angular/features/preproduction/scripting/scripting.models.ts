import { ChapterRow } from '@services/models/novel.models';
import { BlockType, CastMember, Script, ScriptBlock } from '@services/models/scripting.models';
import { ScriptConfig, ScriptPreset, ScriptUnit } from '@services/models/scripting.models';
import { ScriptView } from '@services/models/scripting.models';
import { UnitMeta } from '@services/models/scripting.models';
import { LanguageKey } from '@shared/language/language.models';

export type MoveDirection = 'up' | 'down';

export type ScriptWriteScope = 'missing' | 'range' | 'all';

export type ScriptNarration = 'narrator' | 'cast';

export interface ScriptWriteDraft {
  scope: ScriptWriteScope;
  fromSeq: number;
  toSeq: number;
  overwrite: boolean;
  narration: ScriptNarration;
  heading: boolean;
  pause: boolean;
  maxAttempts: number;
}

export interface ScriptWritePlan {
  run: ChapterRow[];
  keep: number[];
  busy: number[];
  missing: number[];
}

export interface BlockTypeDef {
  type: BlockType;
  icon: string;
  text: boolean;
  who: boolean;
  labelKey: LanguageKey;
  hintKey: LanguageKey;
}

export interface ScriptPresetDef {
  id: ScriptPreset;
  icon: string;
  labelKey: LanguageKey;
  shortKey: LanguageKey;
  blurbKey: LanguageKey;
}

export interface ChoiceDef {
  value: string;
  labelKey: LanguageKey;
}

export interface BlockIds {
  seq: number;
}

export interface SourceParagraph {
  id: string;
  text: string;
}

export interface ScriptSource {
  list: SourceParagraph[];
  map: Record<string, string>;
}

export interface ScriptScene {
  block: ScriptBlock;
  index: number;
  no: number;
  end: number;
  body: ScriptBlock[];
}

export interface ScriptMetrics {
  blocks: number;
  words: number;
  pause: number;
  scenes: number;
  lines: number;
  secs: number;
  byWho: Record<string, number>;
  byType: Partial<Record<BlockType, number>>;
}

export interface BlockPatch {
  text?: string;
  who?: string;
  paren?: string;
  loc?: string;
  time?: string;
  shot?: string;
  ext?: string;
  beat?: string;
  seconds?: number;
}

export interface RailRow {
  unit: ScriptUnit;
  active: boolean;
  metrics: ScriptMetrics | null;
  meta: UnitMeta | null;
  chapters: number[];
}

export interface RailSummary {
  done: number;
  total: number;
  percent: number;
}

export interface KbStatus {
  novel: boolean;
  available: boolean;
  missing: number[];
}

export interface ScriptContext {
  projectId: number;
  script: Script;
  config: ScriptConfig;
  view: ScriptView;
  choose: boolean;
  cast: CastMember[];
  places: string[];
  unit: ScriptUnit | null;
  source: ScriptSource | null;
  hasDefault: boolean;
  metrics: ScriptMetrics | null;
  scenes: ScriptScene[];
  rail: RailRow[];
  railSummary: RailSummary;
  kb: KbStatus;
  chapterMax: number;
}
