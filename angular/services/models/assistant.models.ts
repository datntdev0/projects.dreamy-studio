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
  actions: AssistantScriptingAction[];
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

export interface AssistantActionAnswer {
  decision: AssistantActionDecision;
  note: string;
}

export type ScriptingDiffOp = 'same' | 'added' | 'removed' | 'changed';

export type ScriptingSegmentKind = 'same' | 'added' | 'removed';

export type ScriptingDiffField = 'type' | 'who' | 'paren' | 'ext';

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
