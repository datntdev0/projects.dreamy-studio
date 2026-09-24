import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { ArtStyleSettings } from '@features/artstyle/components/settings.component';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { SettingsScope, SettingsSection, SettingsSectionId } from '../settings.models';
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from '../settings.sections';
import { SettingsDialogService } from '../settings-dialog.service';
import { SettingsBackend } from './backend.component';
import { SettingsCloud } from './cloud.component';
import { SettingsGeneral } from './general.component';
import { SettingsLlm } from './llm.component';
import { SettingsRemote } from './remote.component';

const GROUP_KEYS: Record<SettingsScope, LanguageKey> = {
  app: 'settings.group.app',
  workspace: 'settings.group.workspace',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-dialog',
  imports: [
    ArtStyleSettings,
    Icon,
    CoreModule,
    SettingsBackend,
    SettingsCloud,
    SettingsGeneral,
    SettingsLlm,
    SettingsRemote,
  ],
  templateUrl: './settings.dialog.html',
  host: { 'data-testid': 'settings-dialog' },
})
export class SettingsDialog {
  private readonly dialog = inject(SettingsDialogService);
  private readonly workspace = inject(WorkspaceContextService);

  readonly open = this.dialog.open;
  readonly section = this.dialog.section;
  readonly sections = SETTINGS_SECTIONS;
  readonly groups = SETTINGS_GROUPS;
  readonly workspaceName = computed(this.buildWorkspaceName.bind(this));
  readonly current = computed(this.currentSection.bind(this));

  close(): void {
    this.dialog.closeDialog();
  }

  select(id: SettingsSectionId): void {
    this.dialog.selectSection(id);
  }

  groupKey(scope: SettingsScope): LanguageKey {
    return GROUP_KEYS[scope];
  }

  private buildWorkspaceName(): string {
    return this.workspace.current()?.name ?? '';
  }

  private currentSection(): SettingsSection {
    const id = this.section();
    return this.sections.find((item) => item.id === id) ?? this.sections[0];
  }
}
