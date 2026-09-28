import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { Audiobook, AudiobookConfig, AudioRecord, MixSettings } from './models/audiobook.models';
import { PreviewRequest, SegmentRequest, UnitAudio } from './models/audiobook.models';

@Injectable({ providedIn: 'root' })
export class AudiobookStoreService {
  private readonly ipc = inject(DesktopIpcService);

  audiobookGet(projectId: number): Promise<Audiobook | null> {
    return this.ipc.invoke<Audiobook | null>('production_audiobook_get', { projectId });
  }

  audiobookConfigSave(projectId: number, config: AudiobookConfig): Promise<void> {
    return this.ipc.invoke<void>('production_audiobook_config_save', { projectId, config });
  }

  audiobookMixSave(projectId: number, mix: MixSettings): Promise<MixSettings> {
    return this.ipc.invoke<MixSettings>('production_audiobook_mix_save', { projectId, mix });
  }

  audiobookSegmentGenerate(
    projectId: number,
    unitId: string,
    blockId: string,
    request: SegmentRequest,
  ): Promise<AudioRecord> {
    return this.ipc.invoke<AudioRecord>('production_audiobook_segment_generate', {
      projectId,
      unitId,
      blockId,
      request,
    });
  }

  audiobookUnitGet(projectId: number, unitId: string): Promise<UnitAudio> {
    return this.ipc.invoke<UnitAudio>('production_audiobook_unit_get', { projectId, unitId });
  }

  audiobookVoicePreview(projectId: number, request: PreviewRequest): Promise<ArrayBuffer> {
    return this.ipc.invoke<ArrayBuffer>('production_audiobook_voice_preview', {
      projectId,
      ...request,
    });
  }

  audiobookSegmentAudio(projectId: number, unitId: string, blockId: string): Promise<ArrayBuffer> {
    return this.ipc.invoke<ArrayBuffer>('production_audiobook_segment_audio', {
      projectId,
      unitId,
      blockId,
    });
  }
}
