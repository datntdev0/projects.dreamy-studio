import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { PromptContextService } from '@services/prompt-context.service';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { CoreModule } from '@shared/core.module';

import { SettingsStylesEditor } from './editor.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-styles-panel',
  imports: [CoreModule, SettingsStylesEditor],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'settings-styles-panel' },
})
export class SettingsStylesPanel {
  private readonly prompts = inject(PromptContextService);
  private readonly workspace = inject(WorkspaceContextService);

  constructor() {
    effect(this.syncLoad.bind(this));
  }

  private syncLoad(): void {
    this.workspace.current();
    void this.prompts.ensureLoaded();
  }
}
