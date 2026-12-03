import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';

export interface AppInfo {
  name: string;
  version: string;
}

export type RecentWorkspaceStatus = 'ok' | 'not_found';

export type RecentWorkspaceReason = 'missing' | 'not_a_directory' | 'no_access';

export interface RecentWorkspace {
  path: string;
  name: string;
  lastOpenedAt: string;
  status: RecentWorkspaceStatus;
  reason?: RecentWorkspaceReason;
  projectCount?: number;
  isCurrent?: boolean;
}

export type LoadMode = 'create' | 'open';

export type LoadStepId = 'folder' | 'database';

export type LoadStepState = 'running' | 'done' | 'error';

export interface LoadStartedEvent {
  kind: 'started';
  mode: LoadMode;
  name: string;
  path: string;
}

export interface LoadStepEvent {
  kind: 'step';
  id: LoadStepId;
  state: LoadStepState;
  detail?: string;
}

export interface LoadProgressEvent {
  kind: 'progress';
  percent: number;
}

export type LoadEvent = LoadStartedEvent | LoadStepEvent | LoadProgressEvent;

export interface LoadReadyOutcome {
  result: 'ready';
  name: string;
  path: string;
  mode: LoadMode;
}

export interface LoadCancelledOutcome {
  result: 'cancelled';
}

export type LoadOutcome = LoadReadyOutcome | LoadCancelledOutcome;

export interface CancelledCancelOutcome {
  result: 'cancelled';
}

export interface AlreadyEnteredCancelOutcome {
  result: 'already_entered';
}

export type CancelOutcome = CancelledCancelOutcome | AlreadyEnteredCancelOutcome;

export interface EnteredOutcome {
  result: 'entered';
  name: string;
  path: string;
}

export interface EnterCancelledOutcome {
  result: 'cancelled';
}

export type EnterOutcome = EnteredOutcome | EnterCancelledOutcome;

export interface CurrentWorkspace {
  name: string;
  path: string;
}

export type LoadErrorCode =
  | 'folder_missing'
  | 'folder_not_directory'
  | 'folder_not_readable'
  | 'folder_not_writable'
  | 'db_corrupt'
  | 'db_newer_version'
  | 'db_migration_failed'
  | 'db_io'
  | 'logs_failed'
  | 'backend_missing'
  | 'backend_start_failed'
  | 'backend_timeout';

export interface LoadError {
  step: LoadStepId;
  code: LoadErrorCode;
  detail: string;
}

export function isLoadError(value: unknown): value is LoadError {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  const hasStep = typeof candidate['step'] === 'string';
  const hasCode = typeof candidate['code'] === 'string';
  const hasDetail = typeof candidate['detail'] === 'string';
  return hasStep && hasCode && hasDetail;
}

export function toLoadError(error: unknown, fallbackStep: LoadStepId): LoadError {
  const payload = error instanceof DesktopIpcError ? error.cause : error;
  if (isLoadError(payload)) {
    return payload;
  }
  return { step: fallbackStep, code: 'db_io', detail: String(payload) };
}
