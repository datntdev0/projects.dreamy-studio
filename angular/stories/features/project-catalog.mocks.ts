import { ProjectCatalog, ProjectModuleId } from '@services/models/project.models';
import { ProjectTemplateId } from '@services/models/project.models';

export const PROJECT_CATALOG: ProjectCatalog = {
  modules: [
    { id: 'scripting', stage: 'pre', icon: 'pen', implemented: true },
    { id: 'world', stage: 'pre', icon: 'cube', implemented: false },
    { id: 'lookbook', stage: 'pre', icon: 'layers', implemented: true },
    { id: 'audiobook', stage: 'prod', icon: 'mic', implemented: true },
    { id: 'storybook', stage: 'prod', icon: 'image', implemented: true },
    { id: 'canvas', stage: 'prod', icon: 'nodes', implemented: true },
    { id: 'exporter', stage: 'post', icon: 'film', implemented: true },
  ],
  templates: [
    {
      id: 'audiobook',
      icon: 'mic',
      modules: ['scripting', 'lookbook', 'audiobook', 'storybook', 'exporter'],
      enabled: true,
      requiresNovel: true,
      usesNovel: true,
    },
    {
      id: 'filmseries',
      icon: 'film',
      modules: ['scripting', 'world', 'lookbook', 'canvas', 'exporter'],
      enabled: false,
      requiresNovel: false,
      usesNovel: true,
    },
    {
      id: 'blank',
      icon: 'folder',
      modules: ['scripting', 'lookbook', 'audiobook', 'storybook', 'exporter'],
      enabled: true,
      requiresNovel: false,
      usesNovel: false,
    },
  ],
};

export function catalogTemplateModules(id: ProjectTemplateId): ProjectModuleId[] {
  for (const template of PROJECT_CATALOG.templates) {
    if (template.id === id) {
      return template.modules;
    }
  }
  return [];
}
