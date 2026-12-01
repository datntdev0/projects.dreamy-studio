import { SettingsScope, SettingsSection, SettingsSectionGroup } from './settings.models';

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'general', icon: 'settings', labelKey: 'settings.section.general', scope: 'app' },
  { id: 'llm', icon: 'nodes', labelKey: 'settings.section.llm', scope: 'app' },
  { id: 'backend', icon: 'server', labelKey: 'settings.section.backend', scope: 'app' },
  { id: 'remote', icon: 'globe', labelKey: 'settings.section.remote', scope: 'app' },
  { id: 'cloud', icon: 'cloud', labelKey: 'settings.section.cloud', scope: 'app' },
  { id: 'artStyles', icon: 'pen', labelKey: 'settings.section.artStyles', scope: 'workspace' },
];

const SETTINGS_SCOPES: SettingsScope[] = ['app', 'workspace'];

export const SETTINGS_GROUPS: SettingsSectionGroup[] = SETTINGS_SCOPES.map((scope) => ({
  scope,
  sections: SETTINGS_SECTIONS.filter((item) => item.scope === scope),
}));
