import { LoadMode, LoadStepId, LoadStepState } from '@services/models/workspace.models';
import { LanguageKey, Translatable } from '@shared/language/language.models';

export interface LoadRequest {
  path: string;
  relocateFrom?: string;
  origin?: LoadOrigin;
}

export type LoadStepView = 'pending' | LoadStepState;

export interface LoadStepItem {
  id: LoadStepId;
  state: LoadStepView;
}

export type LoadStatus = 'running' | 'failed';

export type LoadOrigin = 'splash' | 'switch';

export interface LoadState {
  origin: LoadOrigin;
  path: string;
  name: string;
  mode: LoadMode | null;
  steps: LoadStepItem[];
  percent: number;
  status: LoadStatus;
  error: Translatable | null;
}

export type StepState = 'pending' | 'running' | 'done' | 'error';

export type StepsStatus = 'running' | 'failed' | 'done';

export interface StepItem {
  id: string;
  label: LanguageKey;
  state: StepState;
}

export interface StepsView {
  eyebrow: LanguageKey;
  title: string;
  titleKey: LanguageKey | null;
  path: string | null;
  steps: StepItem[];
  status: StepsStatus;
  error: Translatable | null;
}
