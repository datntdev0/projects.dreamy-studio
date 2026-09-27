import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { engineSection } from '@features/library/library.voices.rules';
import { SettingsDialogsService } from '@features/settings/settings.dialogs.service';
import { TabsService } from '@layout/tabs.service';
import { CoreModule } from '@shared/core.module';

import { AudiobookContext } from '../audiobook.models';
import { AudiobookService } from '../audiobook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-voices-inspector-panel',
  host: { 'data-testid': 'audiobook-voices-inspector-panel', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './inspector.panel.html',
})
export class AudiobookVoicesInspectorPanel {
  private readonly audiobook = inject(AudiobookService);
  private readonly settingsDialog = inject(SettingsDialogsService);
  private readonly tabs = inject(TabsService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));

  openLocal(): void {
    this.settingsDialog.openDialog(engineSection('local'));
  }

  openCloud(): void {
    this.settingsDialog.openDialog(engineSection('cloud'));
  }

  openLibrary(): void {
    this.tabs.openVoices();
  }

  private buildContext(): AudiobookContext | null {
    return this.audiobook.contextOf(this.projectId());
  }
}
