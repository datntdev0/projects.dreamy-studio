import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { ExporterAssembleRequest, ExportSettings } from './models/exporter.models';
import { ExporterHardware } from './models/exporter.models';
import {
  ExporterMedia,
  ExporterRender,
  ExporterTimeline,
  ExporterUnit,
} from './models/exporter.models';
import { ExporterSpectrumPayload, ExporterWaveform } from './models/exporter.models';

@Injectable({ providedIn: 'root' })
export class ExporterStoreService {
  private readonly ipc = inject(DesktopIpcService);

  timelineGet(projectId: number): Promise<ExporterTimeline | null> {
    return this.ipc.invoke<ExporterTimeline | null>('postproduction_exporter_get', { projectId });
  }

  timelineSave(projectId: number, timeline: ExporterTimeline): Promise<void> {
    return this.ipc.invoke<void>('postproduction_exporter_save', { projectId, timeline });
  }

  timelineAssemble(projectId: number, request: ExporterAssembleRequest): Promise<ExporterTimeline> {
    return this.ipc.invoke<ExporterTimeline>('postproduction_exporter_assemble', {
      projectId,
      request,
    });
  }

  units(projectId: number): Promise<ExporterUnit[]> {
    return this.ipc.invoke<ExporterUnit[]>('postproduction_exporter_units', { projectId });
  }

  mediaList(projectId: number): Promise<ExporterMedia[]> {
    return this.ipc.invoke<ExporterMedia[]>('postproduction_exporter_media', { projectId });
  }

  mediaImport(projectId: number, paths: string[]): Promise<ExporterMedia[]> {
    return this.ipc.invoke<ExporterMedia[]>('postproduction_exporter_media_import', {
      projectId,
      paths,
    });
  }

  mediaPrepare(projectId: number, mediaId: string): Promise<ExporterMedia> {
    return this.ipc.invoke<ExporterMedia>('postproduction_exporter_media_prepare', {
      projectId,
      mediaId,
    });
  }

  waveform(projectId: number, mediaId: string): Promise<ExporterWaveform> {
    return this.ipc.invoke<ExporterWaveform>('postproduction_exporter_waveform', {
      projectId,
      mediaId,
    });
  }

  spectrum(projectId: number, mediaId: string): Promise<ExporterSpectrumPayload> {
    return this.ipc.invoke<ExporterSpectrumPayload>('postproduction_exporter_spectrum', {
      projectId,
      mediaId,
    });
  }

  hardware(): Promise<ExporterHardware[]> {
    return this.ipc.invoke<ExporterHardware[]>('postproduction_exporter_hardware');
  }

  renderList(projectId: number): Promise<ExporterRender[]> {
    return this.ipc.invoke<ExporterRender[]>('postproduction_exporter_renders', { projectId });
  }

  renderStart(projectId: number, settings: ExportSettings): Promise<ExporterRender> {
    return this.ipc.invoke<ExporterRender>('postproduction_exporter_render', {
      projectId,
      settings,
    });
  }

  premiereExport(projectId: number, settings: ExportSettings): Promise<ExporterRender> {
    return this.ipc.invoke<ExporterRender>('postproduction_exporter_premiere', {
      projectId,
      settings,
    });
  }

  renderCancel(projectId: number, renderId: number): Promise<void> {
    return this.ipc.invoke<void>('postproduction_exporter_render_cancel', { projectId, renderId });
  }

  outputCleanup(projectId: number): Promise<void> {
    return this.ipc.invoke<void>('postproduction_exporter_cleanup', { projectId });
  }

  renderOpen(projectId: number, renderId: number, reveal: boolean): Promise<void> {
    return this.ipc.invoke<void>('postproduction_exporter_render_open', {
      projectId,
      renderId,
      reveal,
    });
  }
}
