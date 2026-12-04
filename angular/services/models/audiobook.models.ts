import { TaskRequest } from './pipeline.models';

export type AudiobookMode = 'prod' | 'voices';

export type MetaState = 'none' | 'stale' | 'done';

export type MixField = 'gap' | 'intro' | 'outro' | 'vol' | 'sentence';

export interface SpeakerVoice {
  voice: number | null;
  speed: number;
}

export interface MixSettings {
  gap: number;
  intro: number;
  outro: number;
  vol: number;
  sentence: number;
}

export interface AudioRecord {
  text: string;
  speaker: string | null;
  voice: number | null;
  speed: number;
  paren: string;
  dur: number;
  at: string;
  source?: string;
}

export interface UnitAudio {
  audio: Record<string, AudioRecord>;
  meta: MetaState | null;
}

export interface AudiobookConfig {
  voices: Record<string, SpeakerVoice>;
}

export interface Audiobook extends AudiobookConfig {
  mix: MixSettings;
  units: Record<string, UnitAudio>;
}

export interface AudiobookView {
  unit: string | null;
  mode: AudiobookMode;
  goto: string | null;
}

export interface AudioStats {
  clips: number;
  seconds: number;
}

export interface SegmentRequest {
  text: string;
  speaker: string | null;
  voice: number;
  speed: number;
  paren: string;
}

export interface AudioStart {
  tasks: TaskRequest[];
  requests: Record<string, SegmentRequest>;
}

export interface PreviewRequest {
  voiceId: number;
  speed: number;
  text: string;
}

export const DEFAULT_MIX: MixSettings = { gap: 0.6, intro: 0.8, outro: 1.5, vol: 0, sentence: 0.3 };

export function emptyView(): AudiobookView {
  return { unit: null, mode: 'prod', goto: null };
}

export function emptyBook(): Audiobook {
  return { voices: {}, mix: { ...DEFAULT_MIX }, units: {} };
}

export function normalizeBook(stored: Partial<Audiobook> | null): Audiobook {
  const book = { ...emptyBook(), ...stored };
  return { ...book, mix: { ...DEFAULT_MIX, ...book.mix } };
}

export function putUnit(book: Audiobook, unitId: string, unit: UnitAudio): Audiobook {
  return { ...book, units: { ...book.units, [unitId]: unit } };
}

export function putMix(book: Audiobook, mix: MixSettings): Audiobook {
  return { ...book, mix };
}

function addUnitAudio(stats: AudioStats, unit: UnitAudio): AudioStats {
  const records = Object.values(unit.audio);
  return {
    clips: stats.clips + records.length,
    seconds: stats.seconds + records.reduce(addRecordDuration, 0),
  };
}

function addRecordDuration(sum: number, record: AudioRecord): number {
  return sum + record.dur;
}

export function bookAudioStats(book: Audiobook): AudioStats {
  return Object.values(book.units).reduce(addUnitAudio, { clips: 0, seconds: 0 });
}
