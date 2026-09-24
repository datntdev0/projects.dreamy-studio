import { Language } from '@shared/language/language.models';
import { Theme } from '@shared/theme/theme.models';

export type SettingsFolderTarget = 'workspace' | 'appData';

export const MAX_PIPELINES_LIMIT = 5;
export const MAX_TASKS_LIMIT = 10;

export interface PipelineSettings {
  maxPipelines?: number;
  maxTasks?: number;
}

export interface GeneralSettings {
  language?: Language;
  theme?: Theme;
  pipelines?: PipelineSettings;
}

export interface LayoutSettings {
  explorerOpen?: boolean;
  inspectorOpen?: boolean;
  bottomOpen?: boolean;
  rightTab?: 'inspector' | 'search' | 'assistant';
  explorerSize?: number;
  inspectorSize?: number;
  bottomSize?: number;
}

export interface KeyStoreView {
  secure: boolean;
  portable: boolean;
}

export interface SettingsView {
  general: GeneralSettings;
  layout: LayoutSettings;
  dataDir: string;
  file: string;
  keyStore: KeyStoreView;
}

export const DEFAULT_MAX_PIPELINES = 1;
export const DEFAULT_MAX_TASKS = 5;
export const DEFAULT_KEY_STORE: KeyStoreView = { secure: true, portable: false };

export function clampLimit(value: number | undefined, max: number, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(1, Math.round(value)));
}
