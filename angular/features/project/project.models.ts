import { TargetLang } from '@services/models/novel.models';
import { ProjectModuleId, ProjectModuleState } from '@services/models/project.models';
import { ProjectTemplateId } from '@services/models/project.models';

export type ProjectStatus = 'active' | 'archived';

export type ProjectViewMode = 'grid' | 'list';

export type ProjectTextVersion = 'original' | TargetLang;

export type ProjectField = 'name' | 'description';

export interface ProjectFilters {
  templates: ProjectTemplateId[];
  status: ProjectStatus[];
}

export interface ProjectTemplate {
  id: ProjectTemplateId;
  icon: string;
  modules: ProjectModuleId[];
  allowedModules: ProjectModuleId[] | null;
  enabled: boolean;
  requiresNovel: boolean;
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

export type ProjectModuleStage = 'pre' | 'prod' | 'post';

export interface ProjectModule {
  id: ProjectModuleId;
  stage: ProjectModuleStage;
  icon: string;
  implemented: boolean;
  available: boolean;
  labelKey: `project.module.${ProjectModuleId}`;
  blurbKey: `project.module.${ProjectModuleId}.blurb`;
}

export interface ProjectModuleRow {
  module: ProjectModule;
  state: ProjectModuleState;
}
