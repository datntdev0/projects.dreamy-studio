import { BackendDownload } from '@services/models/backend.models';

import { SettingsScope, SettingsSection, SettingsSectionGroup } from './settings.models';
import { SkillTabDef } from './settings.models';

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'general', icon: 'settings', labelKey: 'settings.section.general', scope: 'app' },
  { id: 'agents', icon: 'nodes', labelKey: 'settings.section.agents', scope: 'app' },
  { id: 'skills', icon: 'file-code', labelKey: 'settings.section.skills', scope: 'app' },
  { id: 'backend', icon: 'server', labelKey: 'common.localBackend', scope: 'app' },
  { id: 'remote', icon: 'globe', labelKey: 'settings.section.remote', scope: 'app' },
  { id: 'cloud', icon: 'cloud', labelKey: 'common.cloudProviders', scope: 'app' },
  { id: 'prompts', icon: 'prompt', labelKey: 'settings.section.prompts', scope: 'workspace' },
  { id: 'styles', icon: 'image', labelKey: 'settings.section.styles', scope: 'workspace' },
];

export const SKILL_TABS: SkillTabDef[] = [
  {
    id: 'dreamy-chapter-scripting',
    labelKey: 'settings.skills.tab.scripting',
    hintKey: 'settings.skills.tab.scripting.hint',
    icon: 'file-code',
  },
  {
    id: 'dreamy-lookbook-description',
    labelKey: 'settings.skills.tab.lookbook',
    hintKey: 'settings.skills.tab.lookbook.hint',
    icon: 'image',
  },
  {
    id: 'dreamy-storybook-beats',
    labelKey: 'settings.skills.tab.storybook',
    hintKey: 'settings.skills.tab.storybook.hint',
    icon: 'frames',
  },
  {
    id: 'dreamy-novel-dictionary',
    labelKey: 'settings.skills.tab.dictionary',
    hintKey: 'settings.skills.tab.dictionary.hint',
    icon: 'book',
  },
];

const SETTINGS_SCOPES: SettingsScope[] = ['app', 'workspace'];

export const SETTINGS_GROUPS: SettingsSectionGroup[] =
  SETTINGS_SCOPES.map(groupOf).filter(hasSections);

function groupOf(scope: SettingsScope): SettingsSectionGroup {
  return { scope, sections: SETTINGS_SECTIONS.filter((item) => item.scope === scope) };
}

function hasSections(group: SettingsSectionGroup): boolean {
  return group.sections.length > 0;
}

export function downloadPercent(download: BackendDownload): number {
  if (download.totalBytes <= 0) {
    return 0;
  }
  return Math.min(100, Math.floor((download.receivedBytes / download.totalBytes) * 100));
}
