import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { SettingsAgentsPanel } from '../agents/container.panel';
import { SettingsBackendPanel } from '../backend/container.panel';
import { SettingsCloudPanel } from '../cloud/container.panel';
import { SettingsGeneralPanel } from '../general/container.panel';
import { SettingsPromptsPanel } from '../prompts/container.panel';
import { SettingsRemotePanel } from '../remote/container.panel';
import { SettingsDialogsService } from '../settings.dialogs.service';
import { SettingsScope, SettingsSection, SettingsSectionId } from '../settings.models';
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from '../settings.rules';
import { SettingsSkillsPanel } from '../skills/container.panel';
import { SettingsStylesPanel } from '../styles/container.panel';

const GROUP_KEYS: Record<SettingsScope, LanguageKey> = {
  app: 'settings.group.app',
  workspace: 'common.workspace',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-dialog',
  imports: [
    Icon,
    CoreModule,
    SettingsBackendPanel,
    SettingsCloudPanel,
    SettingsGeneralPanel,
    SettingsAgentsPanel,
    SettingsPromptsPanel,
    SettingsRemotePanel,
    SettingsSkillsPanel,
    SettingsStylesPanel,
  ],
  templateUrl: './settings.dialog.html',
  host: { 'data-testid': 'settings-dialog' },
})
export class SettingsDialog {
  private readonly dialog = inject(SettingsDialogsService);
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
