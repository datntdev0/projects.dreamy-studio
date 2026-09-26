import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { SettingsDialogsService } from '@features/settings/settings.dialogs.service';
import { CoreModule } from '@shared/core.module';

import { engineSection } from '../library.voices.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-voice-notice',
  imports: [Icon, CoreModule],
  templateUrl: './voice-notice.component.html',
  host: { 'data-testid': 'library-voice-notice' },
})
export class LibraryVoiceNotice {
  private readonly settingsDialog = inject(SettingsDialogsService);
  openLocal(): void {
    this.settingsDialog.openDialog(engineSection('local'));
  }
  openCloud(): void {
    this.settingsDialog.openDialog(engineSection('cloud'));
  }
}
