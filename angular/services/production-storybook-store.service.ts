import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { Storybook, StorybookBeatDraft, StorybookChapter } from './models/storybook.models';

@Injectable({ providedIn: 'root' })
export class StorybookStoreService {
  private readonly ipc = inject(DesktopIpcService);

  storybookGet(projectId: number): Promise<Storybook> {
    return this.ipc.invoke<Storybook>('production_storybook_get', { projectId });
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
}
