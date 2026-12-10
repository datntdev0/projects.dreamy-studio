import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { Storybook } from './models/storybook.models';

@Injectable({ providedIn: 'root' })
export class StorybookStoreService {
  private readonly ipc = inject(DesktopIpcService);

  storybookGet(projectId: number): Promise<Storybook> {
    return this.ipc.invoke<Storybook>('production_storybook_get', { projectId });
  }
}
