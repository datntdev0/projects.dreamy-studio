import { LanguageKey } from '@shared/language/language.models';

export type SettingsSectionId = 'general' | 'agents' | 'backend' | 'remote' | 'cloud' | 'artStyles';

export type SettingsScope = 'app' | 'workspace';

export interface SettingsSection {
  id: SettingsSectionId;
  icon: string;
  labelKey: LanguageKey;
  scope: SettingsScope;
}

export interface SettingsSectionGroup {
  scope: SettingsScope;
  sections: SettingsSection[];
}

export interface SettingsLoader {
  load(): Promise<void>;
}
