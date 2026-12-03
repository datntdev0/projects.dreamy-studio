import { EntityType, KnowledgeItem, KnowledgeLang } from '@services/models/novel.models';
import { PredicateKind, RuleId, Severity } from '@services/models/novel.models';
import { LanguageKey } from '@shared/language/language.models';

export type KnowledgeTab = 'graph' | 'list' | 'review';

export type KnowledgeListKind = 'entity' | 'fact';

export type AnalyzeMode = 'missing' | 'range' | 'all';

export type ItemState = 'same' | 'edited' | 'new' | 'deleted' | 'merged' | 'removed';

export type DraftPreviewState = 'idle' | 'invalid' | 'resolved' | 'open' | 'clean' | 'warn';

export interface EntityTypeDef {
  key: EntityType;
  icon: string;
  color: string;
  abstract: boolean;
  properties: string[];
  labelKey: LanguageKey;
  hintKey: LanguageKey;
}

export interface PredicateDef {
  key: string;
  kind: PredicateKind;
  labelKey: LanguageKey;
  domain: EntityType[];
  range: EntityType[];
  limit: boolean;
}

export interface RuleDef {
  id: RuleId;
  severity: Severity;
  labelKey: LanguageKey;
  descKey: LanguageKey;
}

export interface KnowledgeIssue {
  id: string;
  rule: RuleId;
  sev: Severity;
  ids: string[];
  message: string;
  values: string[];
}

export interface RuleCount {
  rule: RuleDef;
  count: number;
}

export interface KnowledgeView {
  lang: KnowledgeLang;
  tab: KnowledgeTab;
  q: string;
  type: string;
  chapter: number;
  onlyIssues: boolean;
  sel: string | null;
  rule: RuleId | 'all';
  spoiler: boolean;
  upTo: number;
}

export interface AnalyzeRequest {
  mode: AnalyzeMode;
  from: number;
  to: number;
  overwrite: boolean;
  lang: KnowledgeLang;
}

export interface AnalyzeSummary {
  run: number[];
  keep: number[];
  overwrite: number[];
  noSource: number[];
  missing: number[];
  batches: number[][];
}

export interface KnowledgeEditRequest {
  novelId: number;
  ids: string[];
  issueId: string | null;
  add: KnowledgeListKind | null;
  merge: boolean;
}

export interface KnowledgeAnalyzeRequest {
  novelId: number;
  preset: Partial<AnalyzeRequest>;
}

export interface KnowledgeVisibility {
  items: KnowledgeItem[];
  entities: number;
  facts: number;
  hiddenEntities: number;
  hiddenFacts: number;
}

export interface DraftPreview {
  state: DraftPreviewState;
  added: KnowledgeIssue[];
  fixed: KnowledgeIssue[];
}

export interface GraphLink {
  source: string;
  target: string;
  label: string;
}
