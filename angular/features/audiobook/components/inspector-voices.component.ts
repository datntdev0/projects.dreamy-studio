import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { engineSection } from '@features/library/library.voices.rules';
import { SettingsDialogService } from '@features/settings/settings-dialog.service';
import { TabsService } from '@layout/tabs.service';
import { CoreModule } from '@shared/core.module';

import { AudiobookContext } from '../audiobook.models';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-inspector-voices',
  host: { 'data-testid': 'audiobook-inspector-voices' },
  imports: [Icon, CoreModule],
  templateUrl: './inspector-voices.component.html',
})
export class AudiobookInspectorVoices {
  private readonly settingsDialog = inject(SettingsDialogService);
  private readonly tabs = inject(TabsService);

  readonly ctx = input.required<AudiobookContext>();

  openLocal(): void {
    this.settingsDialog.openDialog(engineSection('local'));
  }

  openCloud(): void {
    this.settingsDialog.openDialog(engineSection('cloud'));
  }

  openLibrary(): void {
    this.tabs.openVoices();
  }
}
