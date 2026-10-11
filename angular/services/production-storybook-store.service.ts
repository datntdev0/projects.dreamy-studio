import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { Storybook, StorybookBeatDraft, StorybookChapter } from './models/storybook.models';
import { StorybookImageEngine } from './models/storybook.models';

@Injectable({ providedIn: 'root' })
export class StorybookStoreService {
  private readonly ipc = inject(DesktopIpcService);

  storybookGet(projectId: number): Promise<Storybook> {
    return this.ipc.invoke<Storybook>('production_storybook_get', { projectId });
  }

  storybookDelete(projectId: number): Promise<void> {
    return this.ipc.invoke<void>('production_storybook_delete', { projectId });
  }

  storybookSave(
    projectId: number,
    chapterId: string,
    beats: StorybookBeatDraft[],
  ): Promise<StorybookChapter> {
    return this.ipc.invoke<StorybookChapter>('production_storybook_save', {
      request: { projectId, chapterId, beats },
    });
  }

  storybookRender(
    projectId: number,
    chapterId: string,
    beatNo: number,
    engine: StorybookImageEngine,
  ): Promise<StorybookChapter> {
    return this.ipc.invoke<StorybookChapter>('production_storybook_render', {
      request: { projectId, chapterId, beatNo, engine },
    });
  }

  storybookPick(): Promise<string | null> {
    return this.ipc.invoke<string | null>('production_storybook_pick');
  }

  storybookImport(
    projectId: number,
    chapterId: string,
    beatNo: number,
    path: string,
  ): Promise<StorybookChapter> {
    return this.ipc.invoke<StorybookChapter>('production_storybook_import', {
      request: { projectId, chapterId, beatNo, source: { kind: 'file', path } },
    });
  }

  storybookClear(projectId: number, chapterId: string, beatNo: number): Promise<StorybookChapter> {
    return this.ipc.invoke<StorybookChapter>('production_storybook_clear', {
      projectId,
      chapterId,
      beatNo,
    });
  }
}
