import { TargetLang } from '@services/models/novel.models';
import { ProjectModuleDef, ProjectModuleId } from '@services/models/project.models';
import { ProjectModuleState, ProjectTemplateDef } from '@services/models/project.models';
import { ProjectTemplateId } from '@services/models/project.models';

export type ProjectStatus = 'active' | 'archived';

export type ProjectViewMode = 'grid' | 'list';

export type ProjectTextVersion = 'original' | TargetLang;

export type ProjectField = 'name' | 'description';

export interface ProjectFilters {
  templates: ProjectTemplateId[];
  status: ProjectStatus[];
}

export interface ProjectTemplate extends ProjectTemplateDef {
  labelKey: `project.template.${ProjectTemplateId}`;
  blurbKey: `project.template.${ProjectTemplateId}.blurb`;
}

export interface ProjectTemplateCount {
  template: ProjectTemplateId;
  count: number;
}

export interface ProjectStatusCount {
  status: ProjectStatus;
  count: number;
}

export interface ProjectModule extends ProjectModuleDef {
  labelKey: `project.module.${ProjectModuleId}`;
  blurbKey: `project.module.${ProjectModuleId}.blurb`;
}

export interface ProjectModuleRow {
  module: ProjectModule;
  state: ProjectModuleState;
}
