export type AssistantScopeKind = 'workspace' | 'novel' | 'project';

export type AssistantRole = 'user' | 'assistant';

export type AssistantView = 'start' | 'sessions' | 'chat';

export interface AssistantScopeTarget {
  kind: 'novel' | 'project';
  id: number;
}

export type AssistantScopeFilter = 'all' | 'workspace' | AssistantScopeTarget;

export interface AssistantScope {
  kind: AssistantScopeKind;
  novelId: number | null;
  projectId: number | null;
}

export interface AssistantCitation {
  novelId: number;
  chapter: number;
  p: number;
  quote: string;
}

export interface AssistantEvent {
  kind: 'activity';
  label: string;
}

export interface AssistantMessage {
  id: string;
  role: AssistantRole;
  text: string;
  createdAt: string;
  activities: string[];
  citations: AssistantCitation[];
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
