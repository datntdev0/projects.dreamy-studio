import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';

export type LibraryKind = 'image' | 'sound' | 'video' | 'prompt' | 'voice';
export type KindCounts = Record<LibraryKind, number>;
export type AssetRights = 'own' | 'licensed' | 'free' | 'other';
export type AssetCheckStatus = 'ok' | 'warn' | 'error';
export type AssetRef = { kind: LibraryKind; id: number };
export type PromptKind = 'image' | 'video' | 'voice' | 'general';
export type VoiceEngineKind = 'local' | 'cloud';
export type VoiceSource = 'preset' | 'clone';
export type VoiceGender = 'female' | 'male' | 'neutral';
export type VoiceReferenceKind = 'sound' | 'file' | 'recording';

export const SOUND_STREAM_SCHEME = 'dreamy-sound';
export const VIDEO_STREAM_SCHEME = 'dreamy-video';

export interface LibraryCollection {
  id: number;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  counts: KindCounts;
}

export interface CollectionInput {
  name: string;
  description?: string;
}

export type CollectionPatch = Partial<CollectionInput>;

export interface LibraryTag {
  tag: string;
  counts: KindCounts;
}

export interface LibrarySummary {
  assets: KindCounts;
  unfiled: KindCounts;
}

export interface LibraryTaxonomy {
  collections: LibraryCollection[];
  tags: LibraryTag[];
  summary: LibrarySummary;
}

export interface LibraryError {
  code: string;
  detail: string;
}

export type LibraryErrorCode =
  | 'no_workspace'
  | 'invalid_input'
  | 'collection_not_found'
  | 'collection_exists'
  | 'tag_exists'
  | 'tag_not_found'
  | 'invalid_tag'
  | 'image_not_found'
  | 'image_unsupported'
  | 'image_too_large'
  | 'image_unreadable'
  | 'sound_not_found'
  | 'sound_unsupported'
  | 'sound_too_large'
  | 'sound_unreadable'
  | 'video_not_found'
  | 'video_unsupported'
  | 'video_too_large'
  | 'video_unreadable'
  | 'prompt_not_found'
  | 'prompt_too_large'
  | 'prompt_unreadable'
  | 'prompt_empty'
  | 'prompt_name_invalid'
  | 'tag_limit'
  | 'io'
  | 'db'
  | 'task'
  | 'unknown';

export interface AssetCheck {
  path: string;
  name: string;
  size: number;
  status: AssetCheckStatus;
  code?: 'empty' | 'unsupported' | 'too_large' | 'not_found' | 'duplicate_name' | 'unreadable';
}

export interface AssetUploadInput {
  collectionId?: number;
  tags: string[];
  rights: AssetRights;
}

export interface AssetPatch {
  name?: string;
  rights?: AssetRights;
  collectionId?: number | null;
  tags?: string[];
}

export interface LibraryImage {
  id: number;
  name: string;
  ext: string;
  size: number;
  width: number;
  height: number;
  rights: AssetRights;
  origin: string;
  collectionId: number | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface LibrarySound {
  id: number;
  name: string;
  ext: string;
  size: number;
  durationMs: number;
  sampleRate: number;
  channels: number;
  overview: number[];
  rights: AssetRights;
  origin: string;
  collectionId: number | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface LibraryVideo {
  id: number;
  name: string;
  ext: string;
  size: number;
  durationMs: number;
  width: number;
  height: number;
  fps: number | null;
  rights: AssetRights;
  origin: string;
  collectionId: number | null;
  tags: string[];
  hasPoster: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryPrompt {
  id: number;
  name: string;
  kind: PromptKind;
  text: string;
  size: number;
  rights: AssetRights;
  origin: string;
  collectionId: number | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PromptCreateInput {
  name: string;
  kind: PromptKind;
  text: string;
  collectionId?: number;
  tags: string[];
  rights: AssetRights;
}

export interface PromptPatch {
  name?: string;
  kind?: PromptKind;
  text?: string;
  rights?: AssetRights;
  collectionId?: number | null;
  tags?: string[];
}

export interface LibraryVoice {
  id: number;
  name: string;
  engine: string;
  engineKind: VoiceEngineKind;
  source: VoiceSource;
  language: string;
  gender: VoiceGender;
  preset: string | null;
  referenceKind: VoiceReferenceKind | null;
  referenceSoundId: number | null;
  referenceName: string;
  referenceText: string;
  sampleText: string;
  rights: AssetRights;
  collectionId: number | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export type PronunciationScope = 'global' | 'voices';

export interface LibraryPronunciation {
  id: number;
  term: string;
  pronunciation: string;
  note: string;
  caseSensitive: boolean;
  enabled: boolean;
  scope: PronunciationScope;
  voiceIds: number[];
  createdAt: string;
  updatedAt: string;
}

export interface PronunciationInput {
  term: string;
  pronunciation: string;
  note: string;
  caseSensitive: boolean;
}

export type PronunciationPatch = Partial<
  Pick<
    LibraryPronunciation,
    'term' | 'pronunciation' | 'note' | 'caseSensitive' | 'enabled' | 'scope' | 'voiceIds'
  >
>;

export type VoiceReference =
  | { kind: 'sound'; soundId: number }
  | { kind: 'file'; path: string; name: string }
  | { kind: 'recording'; data: string; mime: string; durationMs: number };

export interface VoiceInput {
  name: string;
  engine: string;
  engineKind: VoiceEngineKind;
  source: VoiceSource;
  language: string;
  gender: VoiceGender;
  preset: string | null;
  reference: VoiceReference | null;
  referenceText: string;
}

export interface VoicePatch {
  name?: string;
  sampleText?: string;
  referenceText?: string;
  rights?: AssetRights;
  collectionId?: number | null;
  tags?: string[];
}

export interface AssetRow {
  id: number;
  ref: AssetRef;
  name: string;
  size: number;
  createdAt: string;
  tags: string[];
  collectionId: number | null;
  image?: LibraryImage;
  sound?: LibrarySound;
  video?: LibraryVideo;
  prompt?: LibraryPrompt;
  voice?: LibraryVoice;
}

function imageRow(image: LibraryImage): AssetRow {
  return {
    id: image.id,
    ref: { kind: 'image', id: image.id },
    name: image.name,
    size: image.size,
    createdAt: image.createdAt,
    tags: image.tags,
    collectionId: image.collectionId,
    image,
  };
}

function soundRow(sound: LibrarySound): AssetRow {
  return {
    id: sound.id,
    ref: { kind: 'sound', id: sound.id },
    name: sound.name,
    size: sound.size,
    createdAt: sound.createdAt,
    tags: sound.tags,
    collectionId: sound.collectionId,
    sound,
  };
}

function videoRow(video: LibraryVideo): AssetRow {
  return {
    id: video.id,
    ref: { kind: 'video', id: video.id },
    name: video.name,
    size: video.size,
    createdAt: video.createdAt,
    tags: video.tags,
    collectionId: video.collectionId,
    video,
  };
}

function promptRow(prompt: LibraryPrompt): AssetRow {
  return {
    id: prompt.id,
    ref: { kind: 'prompt', id: prompt.id },
    name: prompt.name,
    size: prompt.size,
    createdAt: prompt.createdAt,
    tags: prompt.tags,
    collectionId: prompt.collectionId,
    prompt,
  };
}

function voiceRow(voice: LibraryVoice): AssetRow {
  return {
    id: voice.id,
    ref: { kind: 'voice', id: voice.id },
    name: voice.name,
    size: 0,
    createdAt: voice.createdAt,
    tags: voice.tags,
    collectionId: voice.collectionId,
    voice,
  };
}

export function toAssetRows(
  images: LibraryImage[],
  sounds: LibrarySound[],
  videos: LibraryVideo[],
  prompts: LibraryPrompt[] = [],
  voices: LibraryVoice[] = [],
): AssetRow[] {
  return [
    ...images.map(imageRow),
    ...sounds.map(soundRow),
    ...videos.map(videoRow),
    ...prompts.map(promptRow),
    ...voices.map(voiceRow),
  ];
}

function isLibraryError(value: unknown): value is LibraryError {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate['code'] === 'string' && typeof candidate['detail'] === 'string';
}

export function toLibraryError(error: unknown): LibraryError {
  const payload = error instanceof DesktopIpcError ? error.cause : error;
  return isLibraryError(payload) ? payload : { code: 'unknown', detail: String(payload) };
}
