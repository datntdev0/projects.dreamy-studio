import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { EncoderAssembleRequest, EncoderExportSettings } from './models/encoder.models';
import { EncoderHardware } from './models/encoder.models';
import { EncoderMedia, EncoderRender, EncoderTimeline, EncoderUnit } from './models/encoder.models';
import { EncoderSpectrumFrameRequest, EncoderWaveform } from './models/encoder.models';

@Injectable({ providedIn: 'root' })
export class EncoderStoreService {
  private readonly ipc = inject(DesktopIpcService);

  timelineGet(projectId: number): Promise<EncoderTimeline | null> {
    return this.ipc.invoke<EncoderTimeline | null>('postproduction_encoder_get', { projectId });
  }

  timelineSave(projectId: number, timeline: EncoderTimeline): Promise<void> {
    return this.ipc.invoke<void>('postproduction_encoder_save', { projectId, timeline });
  }

  timelineAssemble(projectId: number, request: EncoderAssembleRequest): Promise<EncoderTimeline> {
    return this.ipc.invoke<EncoderTimeline>('postproduction_encoder_assemble', {
      projectId,
      request,
    });
  }

  units(projectId: number): Promise<EncoderUnit[]> {
    return this.ipc.invoke<EncoderUnit[]>('postproduction_encoder_units', { projectId });
  }

  mediaList(projectId: number): Promise<EncoderMedia[]> {
    return this.ipc.invoke<EncoderMedia[]>('postproduction_encoder_media', { projectId });
  }

  mediaImport(projectId: number, paths: string[]): Promise<EncoderMedia[]> {
    return this.ipc.invoke<EncoderMedia[]>('postproduction_encoder_media_import', {
      projectId,
      paths,
    });
  }

  mediaPrepare(projectId: number, mediaId: string): Promise<EncoderMedia> {
    return this.ipc.invoke<EncoderMedia>('postproduction_encoder_media_prepare', {
      projectId,
      mediaId,
    });
  }

  waveform(projectId: number, mediaId: string): Promise<EncoderWaveform> {
    return this.ipc.invoke<EncoderWaveform>('postproduction_encoder_waveform', {
      projectId,
      mediaId,
    });
  }

  spectrumFrame(projectId: number, request: EncoderSpectrumFrameRequest): Promise<ArrayBuffer> {
    return this.ipc.invoke<ArrayBuffer>('postproduction_encoder_spectrum_frame', {
      projectId,
      request,
    });
  }

  hardware(): Promise<EncoderHardware[]> {
    return this.ipc.invoke<EncoderHardware[]>('postproduction_encoder_hardware');
  }

  renderList(projectId: number): Promise<EncoderRender[]> {
    return this.ipc.invoke<EncoderRender[]>('postproduction_encoder_renders', { projectId });
  }

  renderStart(projectId: number, settings: EncoderExportSettings): Promise<EncoderRender> {
    return this.ipc.invoke<EncoderRender>('postproduction_encoder_render', {
      projectId,
      settings,
    });
  }

  renderCancel(projectId: number, renderId: number): Promise<void> {
    return this.ipc.invoke<void>('postproduction_encoder_render_cancel', { projectId, renderId });
  }

  renderOpen(projectId: number, renderId: number, reveal: boolean): Promise<void> {
    return this.ipc.invoke<void>('postproduction_encoder_render_open', {
      projectId,
      renderId,
      reveal,
    });
  }
}
