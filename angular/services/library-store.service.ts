import { inject, Injectable } from '@angular/core';
import { AssetRow, toAssetRows } from '@features/library/library.assets.models';
import { LibraryImage } from '@features/library/library.images.models';
import { LibraryKind } from '@features/library/library.models';
import { LibraryPrompt } from '@features/library/library.prompts.models';
import { LibrarySound } from '@features/library/library.sounds.models';
import { LibraryVideo } from '@features/library/library.videos.models';
import { LibraryVoice } from '@features/library/library.voices.models';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

@Injectable({ providedIn: 'root' })
export class LibraryStoreService {
  private readonly ipc = inject(DesktopIpcService);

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

  imageThumb(id: number): Promise<string> {
    return this.ipc.invoke<string>('library_image_thumb', { id });
  }

  videoPoster(id: number): Promise<string | null> {
    return this.ipc.invoke<string | null>('library_video_poster', { id });
  }
}
