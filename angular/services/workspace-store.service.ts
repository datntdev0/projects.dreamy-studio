import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { Channel } from '@tauri-apps/api/core';

import { AppInfo, CancelOutcome, LoadEvent, LoadOutcome } from './models/workspace.models';
import { RecentWorkspace } from './models/workspace.models';

@Injectable({ providedIn: 'root' })
export class WorkspaceStoreService {
  private readonly ipc = inject(DesktopIpcService);

  appInfo(): Promise<AppInfo> {
    return this.ipc.invoke<AppInfo>('app_info');
  }

  openNewWindow(): Promise<void> {
    return this.ipc.invoke<void>('app_window_new');
  }

  recentList(): Promise<RecentWorkspace[]> {
    return this.ipc.invoke<RecentWorkspace[]>('recent_list');
  }

  recentRemove(path: string): Promise<void> {
    return this.ipc.invoke<void>('recent_remove', { path });
  }

  measure(path: string): Promise<number> {
    return this.ipc.invoke<number>('workspace_measure', { path });
  }

  delete(path: string): Promise<void> {
    return this.ipc.invoke<void>('workspace_delete', { path });
  }

  folderPick(): Promise<string | null> {
    return this.ipc.invoke<string | null>('folder_pick');
  }

  isCurrent(path: string): Promise<boolean> {
    return this.ipc.invoke<boolean>('workspace_is_current', { path });
  }

  load(path: string, channel: Channel<LoadEvent>, relocateFrom?: string): Promise<LoadOutcome> {
    return this.ipc.invoke<LoadOutcome>('workspace_load', { path, relocateFrom, channel });
  }

  cancel(): Promise<CancelOutcome> {
    return this.ipc.invoke<CancelOutcome>('workspace_cancel');
  }
}
