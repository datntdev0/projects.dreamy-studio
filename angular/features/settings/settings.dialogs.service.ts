import { Injectable, signal } from '@angular/core';

import { SettingsSectionId } from './settings.models';

@Injectable({ providedIn: 'root' })
export class SettingsDialogsService {
  readonly open = signal(false);
  readonly section = signal<SettingsSectionId>('general');

  openDialog(section: SettingsSectionId = 'general'): void {
    this.section.set(section);
    this.open.set(true);
  }

  closeDialog(): void {
    this.open.set(false);
  }

  selectSection(section: SettingsSectionId): void {
    this.section.set(section);
  }
}
