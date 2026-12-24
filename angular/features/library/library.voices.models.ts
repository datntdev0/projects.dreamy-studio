import { VoiceEngineKind, VoiceGender, VoiceReference } from '@services/models/library.models';
import { VoiceSource } from '@services/models/library.models';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';

import { CollectionFilter } from './library.models';
import { VoiceRecording } from './library.voices.recorder';

export type VoicesMode = 'voices' | 'pronunciations';
export type VoicePresetFilter = 'all' | VoiceGender;
export type VoiceReferenceMode = 'library' | 'upload' | 'record';

export interface VoiceReferenceFile {
  path: string;
  name: string;
  size: number | null;
}

export interface VoicePreset {
  id: string;
  name: string;
  gender: VoiceGender;
  region: string;
  style: string;
  language?: string;
  detail?: string;
  previewUrl?: string;
}

export interface VoiceEngine {
  id: string;
  name: string;
  kind: VoiceEngineKind;
  ready: boolean;
  sources: VoiceSource[];
  presets: VoicePreset[];
  searchable: boolean;
}

export interface VoiceEngineGroup {
  kind: VoiceEngineKind;
  engines: VoiceEngine[];
}

export interface VoiceFilters {
  query: string;
  collection: CollectionFilter;
  tags: string[];
}

export interface VoiceReferenceSources {
  mode: VoiceReferenceMode;
  soundId: number | null;
  file: VoiceReferenceFile | null;
  recording: VoiceRecording | null;
}

export interface VoiceDraft {
  name: string;
  engine: VoiceEngine | null;
  source: VoiceSource;
  preset: string;
  reference: VoiceReference | null;
  referenceText: string;
  consent: boolean;
}

export type VoiceTranslate = (key: LanguageKey, params?: LanguageParams) => string;
