import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { AssetCheck, AssetPatch, AssetRow, AssetUploadInput } from './models/library.models';
import { CollectionInput, CollectionPatch, LibraryCollection } from './models/library.models';
import { LibraryImage, LibraryKind, LibraryPrompt, LibrarySound } from './models/library.models';
import { LibrarySummary, LibraryTag, LibraryTaxonomy } from './models/library.models';
import { LibraryPronunciation, LibraryVideo, LibraryVoice } from './models/library.models';
import { PromptCreateInput, PronunciationInput, PronunciationPatch } from './models/library.models';
import { PromptPatch, SOUND_STREAM_SCHEME, toAssetRows } from './models/library.models';
import { VIDEO_STREAM_SCHEME, VoiceInput, VoicePatch } from './models/library.models';

export type UploadableKind = 'image' | 'sound' | 'video';

@Injectable({ providedIn: 'root' })
export class LibraryStoreService {
  private readonly ipc = inject(DesktopIpcService);

  async taxonomy(): Promise<LibraryTaxonomy> {
    const [collections, tags, summary] = await Promise.all([
      this.collectionList(),
      this.tagList(),
      this.summary(),
    ]);
    return { collections, tags, summary };
  }

  summary(): Promise<LibrarySummary> {
    return this.ipc.invoke<LibrarySummary>('library_summary');
  }

  collectionList(): Promise<LibraryCollection[]> {
    return this.ipc.invoke<LibraryCollection[]>('library_collection_list');
  }

  collectionCreate(input: CollectionInput): Promise<LibraryCollection> {
    return this.ipc.invoke<LibraryCollection>('library_collection_create', { input });
  }

  collectionUpdate(id: number, patch: CollectionPatch): Promise<LibraryCollection> {
    return this.ipc.invoke<LibraryCollection>('library_collection_update', { id, patch });
  }

  collectionDelete(id: number): Promise<number> {
    return this.ipc.invoke<number>('library_collection_delete', { id });
  }

  tagList(): Promise<LibraryTag[]> {
    return this.ipc.invoke<LibraryTag[]>('library_tag_list');
  }

  tagRename(from: string, to: string): Promise<LibraryTag> {
    return this.ipc.invoke<LibraryTag>('library_tag_rename', { from, to });
  }

  tagMerge(from: string, into: string): Promise<LibraryTag> {
    return this.ipc.invoke<LibraryTag>('library_tag_merge', { from, into });
  }

  tagDelete(tag: string): Promise<number> {
    return this.ipc.invoke<number>('library_tag_delete', { tag });
  }

  listImages(): Promise<LibraryImage[]> {
    return this.ipc.invoke<LibraryImage[]>('library_image_list');
  }

  listSounds(): Promise<LibrarySound[]> {
    return this.ipc.invoke<LibrarySound[]>('library_sound_list');
  }

  listVideos(): Promise<LibraryVideo[]> {
    return this.ipc.invoke<LibraryVideo[]>('library_video_list');
  }

  listPrompts(): Promise<LibraryPrompt[]> {
    return this.ipc.invoke<LibraryPrompt[]>('library_prompt_list');
  }

  async listPronunciations(): Promise<LibraryPronunciation[]> {
    return (
      (await this.ipc.invoke<LibraryPronunciation[] | undefined>('library_pronunciation_list')) ??
      []
    );
  }

  pronunciationCreate(input: PronunciationInput): Promise<LibraryPronunciation> {
    return this.ipc.invoke<LibraryPronunciation>('library_pronunciation_create', { input });
  }

  pronunciationUpdate(id: number, patch: PronunciationPatch): Promise<LibraryPronunciation> {
    return this.ipc.invoke<LibraryPronunciation>('library_pronunciation_update', { id, patch });
  }

  async pronunciationDelete(id: number): Promise<void> {
    await this.ipc.invoke<number>('library_pronunciation_delete', { id });
  }

  async listVoices(): Promise<LibraryVoice[]> {
    return (await this.ipc.invoke<LibraryVoice[] | undefined>('library_voice_list')) ?? [];
  }

  async list(kind: LibraryKind): Promise<AssetRow[]> {
    switch (kind) {
      case 'image':
        return toAssetRows(await this.listImages(), [], []);
      case 'sound':
        return toAssetRows([], await this.listSounds(), []);
      case 'video':
        return toAssetRows([], [], await this.listVideos());
      case 'prompt':
        return toAssetRows([], [], [], await this.listPrompts());
      case 'voice':
        return toAssetRows([], [], [], [], await this.listVoices());
    }
  }

  pick(kind: UploadableKind): Promise<string[]> {
    return this.ipc.invoke<string[]>(`library_${kind}_pick`);
  }

  inspect(kind: UploadableKind, paths: string[]): Promise<AssetCheck[]> {
    return this.ipc.invoke<AssetCheck[]>(`library_${kind}_inspect`, { paths });
  }

  upload<T>(kind: UploadableKind, path: string, input: AssetUploadInput): Promise<T> {
    return this.ipc.invoke<T>(`library_${kind}_upload`, { path, input });
  }

  update<T>(kind: UploadableKind, id: number, patch: AssetPatch): Promise<T> {
    return this.ipc.invoke<T>(`library_${kind}_update`, { id, patch });
  }

  remove(kind: LibraryKind, ids: number[]): Promise<number> {
    return this.ipc.invoke<number>(`library_${kind}_delete`, { ids });
  }

  imageThumb(id: number): Promise<string> {
    return this.ipc.invoke<string>('library_image_thumb', { id });
  }

  imageRead(id: number): Promise<string> {
    return this.ipc.invoke<string>('library_image_read', { id });
  }

  soundPeaks(id: number): Promise<string> {
    return this.ipc.invoke<string>('library_sound_peaks', { id });
  }

  soundSource(id: number): string {
    return this.ipc.mediaUrl(SOUND_STREAM_SCHEME, String(id));
  }

  videoPoster(id: number): Promise<string | null> {
    return this.ipc.invoke<string | null>('library_video_poster', { id });
  }

  videoSource(id: number): string {
    return this.ipc.mediaUrl(VIDEO_STREAM_SCHEME, String(id));
  }

  promptCreate(input: PromptCreateInput): Promise<LibraryPrompt> {
    return this.ipc.invoke<LibraryPrompt>('library_prompt_create', { input });
  }

  promptUpdate(id: number, patch: PromptPatch): Promise<LibraryPrompt> {
    return this.ipc.invoke<LibraryPrompt>('library_prompt_update', { id, patch });
  }

  voiceCreate(input: VoiceInput): Promise<LibraryVoice> {
    return this.ipc.invoke<LibraryVoice>('library_voice_create', { input });
  }

  voiceUpdate(id: number, patch: VoicePatch): Promise<LibraryVoice> {
    return this.ipc.invoke<LibraryVoice>('library_voice_update', { id, patch });
  }

  voicePreview(id: number): Promise<ArrayBuffer> {
    return this.ipc.invoke<ArrayBuffer>('library_voice_preview', { id });
  }
}
