import { SkillId } from '@services/models/skill.models';
import { LanguageKey } from '@shared/language/language.models';

export type SettingsSectionId =
  'general' | 'agents' | 'skills' | 'backend' | 'remote' | 'cloud' | 'prompts' | 'styles';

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

export interface SkillTabDef {
  id: SkillId;
  labelKey: LanguageKey;
  hintKey: LanguageKey;
  icon: string;
}

export interface SettingsLoader {
  load(): Promise<void>;
}

export interface SettingsChoiceUsageLabels {
  heading: LanguageKey;
  hint: LanguageKey;
  use: LanguageKey;
}

export interface SettingsChoiceLabels {
  heading: LanguageKey;
  customHint: LanguageKey;
  builtinHint: LanguageKey;
  duplicate: LanguageKey;
  rename: LanguageKey;
  renameField: LanguageKey;
}
