import { DictDraft, DictEntryType, TargetLang } from './novel.models';
import { CastMember, ScriptBlock, ScriptUnitKind } from './scripting.models';

export type AssistantScopeKind = 'workspace' | 'novel' | 'project';

export type AssistantRole = 'user' | 'assistant';

export interface AssistantScope {
  kind: AssistantScopeKind;
  novelId: number | null;
  projectId: number | null;
}

export interface AssistantStartRequest {
  seq: number;
  scope: AssistantScope;
  draft: string;
}

export function novelScope(novelId: number): AssistantScope {
  return { kind: 'novel', novelId, projectId: null };
}

export function projectScope(projectId: number): AssistantScope {
  return { kind: 'project', novelId: null, projectId };
}

export interface AssistantCitation {
  novelId: number;
  chapter: number;
  p: number;
  quote: string;
}

export interface AssistantActivityEvent {
  kind: 'activity';
  label: string;
}

export type AssistantEvent = AssistantActivityEvent;

export interface AssistantMessage {
  id: string;
  role: AssistantRole;
  text: string;
  createdAt: string;
  activities: string[];
  citations: AssistantCitation[];
  actionId: string | null;
  actions: AssistantAction[];
}

export interface AssistantSessionSummary {
  id: string;
  title: string;
  scope: AssistantScope;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  preview: string;
}

export interface AssistantSession extends AssistantSessionSummary {
  messages: AssistantMessage[];
}

export type AssistantActionStatus = 'pending' | 'accepted' | 'rejected';

export type AssistantActionDecision = 'accept' | 'reject';

export type AssistantLookbookKind = 'character' | 'location' | 'artifact';

export type LookbookDiffTarget = 'entry' | 'variant';

export interface AssistantActionAnswer {
  decision: AssistantActionDecision;
  note: string;
}

export type ScriptingDiffOp = 'same' | 'added' | 'removed' | 'changed';

export type ScriptingSegmentKind = 'same' | 'added' | 'removed';

export type ScriptingDiffField = 'type' | 'who' | 'paren' | 'ext';

export type DictionaryDiffField = 'type' | 'note';

export type StorybookDiffField = 'shot' | 'characters' | 'location' | 'variants';

export interface ScriptingDiffSegment {
  kind: ScriptingSegmentKind;
  text: string;
}

export interface ScriptingFieldChange {
  field: ScriptingDiffField;
  from: string;
  to: string;
}

export interface ScriptingDiffRow {
  op: ScriptingDiffOp;
  block: ScriptBlock;
  segments: ScriptingDiffSegment[];
  fields: ScriptingFieldChange[];
}

export interface ScriptingDiffStats {
  added: number;
  removed: number;
  changed: number;
}

export interface ScriptingDiff {
  stats: ScriptingDiffStats;
  rows: ScriptingDiffRow[];
}

export interface AssistantScriptingAction {
  id: string;
  kind: 'scripting';
  projectId: number;
  unitId: string;
  unit: ScriptUnitKind;
  unitNo: number;
  unitTitle: string;
  summary: string;
  cast: CastMember[];
  diff: ScriptingDiff;
  incoming: ScriptBlock[];
  status: AssistantActionStatus;
  note: string | null;
  createdAt: string;
}

export interface LookbookDiffRow {
  target: LookbookDiffTarget;
  id: string;
  name: string;
  op: ScriptingDiffOp;
  segments: ScriptingDiffSegment[];
}

export interface LookbookDiff {
  stats: ScriptingDiffStats;
  rows: LookbookDiffRow[];
}

export interface LookbookVariantText {
  id: string;
  description: string;
}

export interface LookbookNewEntry {
  kind: AssistantLookbookKind;
  name: string;
  kbId: string | null;
}

export interface LookbookNewVariant {
  name: string;
  description: string;
}

export interface LookbookIncoming {
  entry: LookbookNewEntry | null;
  description: string | null;
  variants: LookbookVariantText[];
  added: LookbookNewVariant[];
}

export interface AssistantLookbookAction {
  id: string;
  kind: 'lookbook';
  projectId: number;
  entryId: string;
  entryKind: AssistantLookbookKind;
  entryName: string;
  summary: string;
  diff: LookbookDiff;
  incoming: LookbookIncoming;
  status: AssistantActionStatus;
  note: string | null;
  createdAt: string;
}

export interface StorybookFieldChange {
  field: StorybookDiffField;
  from: string;
  to: string;
}

export interface StorybookDiffRow {
  op: ScriptingDiffOp;
  no: number;
  from: string;
  to: string;
  shot: string;
  cast: string[];
  place: string | null;
  picture: boolean;
  prompt: string;
  segments: ScriptingDiffSegment[];
  fields: StorybookFieldChange[];
}

export interface StorybookDiff {
  stats: ScriptingDiffStats;
  rows: StorybookDiffRow[];
}

export interface StorybookBeatDraft {
  from: string;
  to: string;
  shot: string;
  characters: string[];
  location: string | null;
  variants: Record<string, string>;
  prompt: string;
}

export interface AssistantStorybookAction {
  id: string;
  kind: 'storybook';
  projectId: number;
  unitId: string;
  unitNo: number;
  unitTitle: string;
  summary: string;
  diff: StorybookDiff;
  incoming: StorybookBeatDraft[];
  status: AssistantActionStatus;
  note: string | null;
  createdAt: string;
}

export interface DictionaryFieldChange {
  field: DictionaryDiffField;
  from: string;
  to: string;
}

export interface DictionaryDiffRow {
  op: ScriptingDiffOp;
  src: string;
  type: DictEntryType;
  note: string;
  count: number;
  segments: ScriptingDiffSegment[];
  fields: DictionaryFieldChange[];
}

export interface DictionaryDiff {
  stats: ScriptingDiffStats;
  rows: DictionaryDiffRow[];
}

export interface DictionaryIncoming {
  entries: DictDraft[];
  removed: string[];
}

export interface AssistantDictionaryAction {
  id: string;
  kind: 'dictionary';
  novelId: number;
  novelTitle: string;
  targetId: string;
  lang: TargetLang;
  summary: string;
  diff: DictionaryDiff;
  incoming: DictionaryIncoming;
  status: AssistantActionStatus;
  note: string | null;
  createdAt: string;
}

export type AssistantAction =
  | AssistantScriptingAction
  | AssistantLookbookAction
  | AssistantStorybookAction
  | AssistantDictionaryAction;
