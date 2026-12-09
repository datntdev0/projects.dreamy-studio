import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { EncoderExportSettings, EncoderRender, EncoderTimeline } from './models/encoder.models';

@Injectable({ providedIn: 'root' })
export class EncoderStoreService {
  private readonly ipc = inject(DesktopIpcService);

  timelineGet(projectId: number): Promise<EncoderTimeline | null> {
    return this.ipc.invoke<EncoderTimeline | null>('postproduction_encoder_get', { projectId });
  }

  timelineSave(projectId: number, timeline: EncoderTimeline): Promise<void> {
    return this.ipc.invoke<void>('postproduction_encoder_save', { projectId, timeline });
  }

  timelineAssemble(projectId: number): Promise<EncoderTimeline> {
    return this.ipc.invoke<EncoderTimeline>('postproduction_encoder_assemble', { projectId });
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
}
