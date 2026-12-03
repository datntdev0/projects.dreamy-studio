import { LoadError, LoadErrorCode, LoadEvent, LoadMode } from '@services/models/workspace.models';
import {
  LoadStepId,
  RecentWorkspace,
  RecentWorkspaceReason,
} from '@services/models/workspace.models';
import { LanguageKey, LanguageParams, Translatable } from '@shared/language/language.models';

import { LoadOrigin, LoadState, LoadStepItem, LoadStepView, StepItem } from './workspace.models';
import { StepsView } from './workspace.models';

export type Translate = (key: LanguageKey, params?: LanguageParams) => string;

export const STEP_ORDER: LoadStepId[] = ['folder', 'database'];

export const STEP_NAME_KEYS: Record<LoadStepId, LanguageKey> = {
  folder: 'loading.stepName.folder',
  database: 'loading.stepName.database',
};

export const STEP_KEYS: Record<LoadStepId, LanguageKey> = {
  folder: 'loading.step.folder',
  database: 'loading.step.database',
};

export const MODE_KEYS: Record<LoadMode, LanguageKey> = {
  create: 'loading.mode.create',
  open: 'loading.mode.open',
};

export const ERROR_CAUSE_KEYS: Record<LoadErrorCode, LanguageKey> = {
  folder_missing: 'loading.cause.folder_missing',
  folder_not_directory: 'loading.cause.folder_not_directory',
  folder_not_readable: 'loading.cause.folder_not_readable',
  folder_not_writable: 'loading.cause.folder_not_writable',
  db_corrupt: 'loading.cause.db_corrupt',
  db_newer_version: 'loading.cause.db_newer_version',
  db_migration_failed: 'loading.cause.db_migration_failed',
  db_io: 'loading.cause.db_io',
  logs_failed: 'loading.cause.logs_failed',
  backend_missing: 'loading.cause.backend_missing',
  backend_start_failed: 'loading.cause.backend_start_failed',
  backend_timeout: 'loading.cause.backend_timeout',
};

export const CODES_WITHOUT_DETAIL: LoadErrorCode[] = [
  'folder_missing',
  'folder_not_directory',
  'db_newer_version',
];

const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const KILO = 1024;

const REASON_KEYS: Record<RecentWorkspaceReason, LanguageKey> = {
  missing: 'splash.reason.missing',
  not_a_directory: 'splash.reason.not_a_directory',
  no_access: 'splash.reason.no_access',
};

export function folderName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const segments = trimmed.split(/[\\/]/);
  const last = segments[segments.length - 1];
  return last ? last : path;
}

export function pendingStep(id: LoadStepId): LoadStepItem {
  return { id, state: 'pending' };
}

export function initialLoadState(path: string, origin: LoadOrigin): LoadState {
  return {
    origin,
    path,
    name: folderName(path),
    mode: null,
    steps: STEP_ORDER.map(pendingStep),
    percent: 0,
    status: 'running',
    error: null,
  };
}

export function replaceStep(
  steps: LoadStepItem[],
  id: LoadStepId,
  state: LoadStepView,
): LoadStepItem[] {
  return steps.map((step) => (step.id === id ? { ...step, state } : step));
}

export function applyLoadEvent(state: LoadState, event: LoadEvent): LoadState {
  switch (event.kind) {
    case 'started':
      return { ...state, mode: event.mode, name: event.name, path: event.path };
    case 'step':
      return {
        ...state,
        steps: replaceStep(state.steps, event.id, event.state),
      };
    case 'progress':
      return { ...state, percent: event.percent };
  }
}

export function markLoadFailed(state: LoadState, step: LoadStepId): LoadState {
  return {
    ...state,
    steps: replaceStep(state.steps, step, 'error'),
    status: 'failed',
  };
}

export function loadErrorMessage(error: LoadError, translate: Translate): Translatable {
  const showDetail = error.detail !== '' && !CODES_WITHOUT_DETAIL.includes(error.code);
  return {
    key: 'loading.error',
    params: {
      step: translate(STEP_NAME_KEYS[error.step]),
      cause: translate(ERROR_CAUSE_KEYS[error.code]),
      suffix: showDetail ? ` (${error.detail})` : '',
    },
  };
}

export function modeKey(mode: LoadMode | null): LanguageKey {
  return mode ? MODE_KEYS[mode] : 'loading.mode.prepare';
}

export function stepKey(id: LoadStepId): LanguageKey {
  return STEP_KEYS[id];
}

function stepView(step: LoadStepItem): StepsView['steps'][number] {
  return { id: step.id, label: stepKey(step.id), state: step.state };
}

export function loadView(state: LoadState): StepsView {
  return {
    eyebrow: modeKey(state.mode),
    title: state.name,
    titleKey: null,
    path: state.path,
    steps: state.steps.map(stepView),
    status: state.status === 'failed' ? 'failed' : 'running',
    error: state.error,
  };
}

export function ratioPercent(received: number, total: number): number {
  return total > 0 ? Math.floor((received / total) * 100) : 0;
}

export function stepsPercent(steps: StepItem[]): number {
  const done = steps.filter((step) => step.state === 'done').length;
  return ratioPercent(done, steps.length);
}

export function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= KILO && unit < SIZE_UNITS.length - 1) {
    value /= KILO;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${SIZE_UNITS[unit]}`;
}

export function formatLastOpened(iso: string, locale: string): string {
  const date = new Date(iso);
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  return Number.isNaN(date.getTime()) ? iso : format.format(date);
}

export function reasonKey(reason: RecentWorkspaceReason | undefined): LanguageKey {
  return REASON_KEYS[reason ?? 'missing'];
}

export function projectsKey(count: number): LanguageKey {
  return count === 1 ? 'splash.recent.projects.one' : 'splash.recent.projects.other';
}

export function isAccessible(row: RecentWorkspace): boolean {
  return row.status === 'ok';
}

export function firstAccessiblePath(rows: RecentWorkspace[]): string | null {
  return rows.find(isAccessible)?.path ?? null;
}
