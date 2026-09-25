import { VoiceEngineKind, VoiceGender, VoiceSource } from '@services/models/library.models';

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

export const VOICE_LANGUAGES = ['vi', 'en', 'ja', 'zh', 'ko', 'multi'] as const;
export const VOICE_GENDERS: VoiceGender[] = ['female', 'male', 'neutral'];
export const VOICE_SOURCES: VoiceSource[] = ['preset', 'clone'];
export const VOICE_REFERENCE_MODES: VoiceReferenceMode[] = ['library', 'upload', 'record'];
export const VOICE_ENGINE_KINDS: VoiceEngineKind[] = ['local', 'cloud'];

export interface VoiceEngineGroup {
  kind: VoiceEngineKind;
  engines: VoiceEngine[];
}
