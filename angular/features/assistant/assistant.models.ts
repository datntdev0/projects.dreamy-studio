import { AssistantEvent, AssistantSession } from '@services/models/assistant.models';
import type { Channel } from '@tauri-apps/api/core';

export type AssistantView = 'start' | 'sessions' | 'chat';

export interface AssistantScopeTarget {
  kind: 'novel' | 'project';
  id: number;
}

export type AssistantScopeFilter = 'all' | 'workspace' | AssistantScopeTarget;

export type AssistantRequest = (onEvent: Channel<AssistantEvent>) => Promise<AssistantSession>;
