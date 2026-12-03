export type AssistantView = 'start' | 'sessions' | 'chat';

export interface AssistantScopeTarget {
  kind: 'novel' | 'project';
  id: number;
}

export type AssistantScopeFilter = 'all' | 'workspace' | AssistantScopeTarget;
