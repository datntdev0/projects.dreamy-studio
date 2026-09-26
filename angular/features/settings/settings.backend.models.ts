import { LanguageKey, LanguageParams } from '@shared/language/language.models';

export type BackendKind = 'local' | 'remote';

export interface BackendMessage {
  key: LanguageKey;
  tone: 'ok' | 'warn' | 'mute';
  busy: boolean;
  params?: LanguageParams;
}

export interface BackendCopy {
  tabs: LanguageKey;
  gpuNone: LanguageKey;
  deviceNoGpu: LanguageKey;
  cpuWarn: LanguageKey;
  modelsIntro: LanguageKey;
  modelsEmpty: LanguageKey;
  note: LanguageKey;
  folderHint: LanguageKey;
}
