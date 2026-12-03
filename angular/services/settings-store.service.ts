import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { Theme } from '@shared/theme/theme.models';

import { GeneralSettings, LayoutSettings, SettingsFolderTarget } from './models/settings.models';
import { SettingsView } from './models/settings.models';

@Injectable({ providedIn: 'root' })
export class SettingsStoreService {
  private readonly ipc = inject(DesktopIpcService);
  private writes: Promise<void> = Promise.resolve();

  whenWritten(): Promise<void> {
    return this.writes;
  }

  get(): Promise<SettingsView> {
    return this.ipc.invoke<SettingsView>('settings_get');
  }

  saveGeneral(general: GeneralSettings): Promise<GeneralSettings> {
    return this.enqueue(this.invokeGeneralSave.bind(this, general));
  }

  saveLayout(layout: LayoutSettings): Promise<LayoutSettings> {
    return this.enqueue(this.invokeLayoutSave.bind(this, layout));
  }

  openFolder(target: SettingsFolderTarget): Promise<void> {
    return this.ipc.invoke<void>('settings_folder_open', { target });
  }

  setWindowBackground(theme: Theme): Promise<void> {
    return this.ipc.invoke<void>('window_background_set', { theme });
  }

  private enqueue<TResult>(write: () => Promise<TResult>): Promise<TResult> {
    const result = this.writes.then(write);
    this.writes = this.settle(result);
    return result;
  }

  private async settle(write: Promise<unknown>): Promise<void> {
    try {
      await write;
    } catch {
      return;
    }
  }

  private invokeGeneralSave(general: GeneralSettings): Promise<GeneralSettings> {
    return this.ipc.invoke<GeneralSettings>('settings_general_save', { general });
  }

  private invokeLayoutSave(layout: LayoutSettings): Promise<LayoutSettings> {
    return this.ipc.invoke<LayoutSettings>('settings_layout_save', { layout });
  }
}
