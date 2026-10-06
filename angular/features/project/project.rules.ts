import { PickerOption } from '@components/picker';
import { idleModuleState, moduleStateById } from '@services/models/project.models';
import { ProjectModuleId, ProjectModuleState } from '@services/models/project.models';
import { ProjectModuleStatus, ProjectPatch, ProjectSummary } from '@services/models/project.models';
import { ProjectTemplateId } from '@services/models/project.models';
import { PromptStyle } from '@services/models/prompt.models';
import { LanguageKey } from '@shared/language/language.models';

import { ProjectField, ProjectFilters, ProjectModule, ProjectModuleRow } from './project.models';
import { ProjectModuleStage, ProjectStatus, ProjectTemplate } from './project.models';

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'audiobook',
    icon: 'mic',
    modules: ['scripting', 'lookbook', 'audiobook', 'storybook'],
    enabled: true,
    requiresNovel: true,
    labelKey: 'project.template.audiobook',
    blurbKey: 'project.template.audiobook.blurb',
  },
  {
    id: 'filmseries',
    icon: 'film',
    modules: ['scripting', 'world', 'storyboard', 'lookbook', 'canvas', 'video'],
    enabled: false,
    requiresNovel: false,
    labelKey: 'project.template.filmseries',
    blurbKey: 'project.template.filmseries.blurb',
  },
  {
    id: 'blank',
    icon: 'folder',
    modules: [],
    enabled: false,
    requiresNovel: false,
    labelKey: 'project.template.blank',
    blurbKey: 'project.template.blank.blurb',
  },
];

export const DEFAULT_TEMPLATE: ProjectTemplateId = 'audiobook';

const ART_STYLE_MODULES: ProjectModuleId[] = ['lookbook', 'storyboard'];

export function templateDef(id: ProjectTemplateId): ProjectTemplate | null {
  for (const template of PROJECT_TEMPLATES) {
    if (template.id === id) {
      return template;
    }
  }
  return null;
}

export function isTemplateEnabled(id: ProjectTemplateId): boolean {
  return templateDef(id)?.enabled ?? false;
}

export function templateRequiresNovel(id: ProjectTemplateId): boolean {
  return templateDef(id)?.requiresNovel ?? false;
}

function moduleDef(
  id: ProjectModuleId,
  stage: ProjectModuleStage,
  icon: string,
  implemented: boolean,
  available = true,
): ProjectModule {
  return {
    id,
    stage,
    icon,
    implemented,
    available,
    labelKey: `project.module.${id}`,
    blurbKey: `project.module.${id}.blurb`,
  };
}

export const PROJECT_MODULES: ProjectModule[] = [
  moduleDef('scripting', 'pre', 'pen', true),
  moduleDef('world', 'pre', 'cube', false, false),
  moduleDef('storyboard', 'pre', 'frames', true, false),
  moduleDef('lookbook', 'pre', 'layers', true),
  moduleDef('audiobook', 'prod', 'mic', true),
  moduleDef('storybook', 'prod', 'image', true),
  moduleDef('canvas', 'prod', 'nodes', true),
  moduleDef('video', 'post', 'film', true, false),
];

export const PROJECT_MODULE_STAGES: ProjectModuleStage[] = ['pre', 'prod', 'post'];

const MODULE_BADGE_CLASSES: Record<ProjectModuleStatus, string> = {
  idle: '',
  doing: 'badge-running',
  done: 'badge-success',
  stale: 'badge-warning',
};

function matchesProject(project: ProjectSummary, filters: ProjectFilters, needle: string): boolean {
  const templateOk = filters.templates.length === 0 || filters.templates.includes(project.template);
  const statusOk = filters.status.length === 0 || filters.status.includes(projectStatus(project));
  const queryOk =
    !needle || `${project.name} ${project.description}`.toLocaleLowerCase().includes(needle);
  return templateOk && statusOk && queryOk;
}

function compareProjectUpdates(a: ProjectSummary, b: ProjectSummary): number {
  return Number(a.archived) - Number(b.archived) || b.updatedAt.localeCompare(a.updatedAt);
}

export function validateProjectName(name: string): 'empty' | null {
  return name.trim() ? null : 'empty';
}

export function projectFieldPatch(field: ProjectField, raw: string): ProjectPatch | null {
  const value = raw.trim();
  if (field === 'name') {
    return validateProjectName(value) === null ? { name: value } : null;
  }
  return { description: value };
}

export function toggled<T>(values: T[], value: T): T[] {
  const index = values.indexOf(value);
  return index < 0 ? [...values, value] : [...values.slice(0, index), ...values.slice(index + 1)];
}

export function projectStatus(project: Pick<ProjectSummary, 'archived'>): ProjectStatus {
  return project.archived ? 'archived' : 'active';
}

export function filterProjects(
  projects: ProjectSummary[],
  filters: ProjectFilters,
  query: string,
): ProjectSummary[] {
  const needle = query.trim().toLocaleLowerCase();
  const visible: ProjectSummary[] = [];
  for (const project of projects) {
    if (matchesProject(project, filters, needle)) {
      visible.push(project);
    }
  }
  return visible;
}

export function sortProjects(projects: ProjectSummary[]): ProjectSummary[] {
  return [...projects].sort(compareProjectUpdates);
}

export function isProjectTemplate(value: string): value is ProjectTemplateId {
  return templateDef(value as ProjectTemplateId) !== null;
}

export function templateIcon(id: ProjectTemplateId): string {
  return templateDef(id)?.icon ?? 'folder';
}

export function templateKey(id: ProjectTemplateId): LanguageKey {
  return `project.template.${id}`;
}

export function projectCode(id: number): string {
  return `PRJ-${String(id).padStart(4, '0')}`;
}

export function isProjectModuleId(value: string): value is ProjectModuleId {
  for (const module of PROJECT_MODULES) {
    if (module.id === value) {
      return true;
    }
  }
  return false;
}

export function projectModule(id: ProjectModuleId): ProjectModule {
  for (const module of PROJECT_MODULES) {
    if (module.id === id) {
      return module;
    }
  }
  return PROJECT_MODULES[0];
}

function moduleRowOf(states: ProjectModuleState[], module: ProjectModule): ProjectModuleRow {
  return { module, state: moduleStateById(states, module.id) ?? idleModuleState(module.id) };
}

export function moduleRows(
  template: ProjectTemplateId,
  states: ProjectModuleState[],
): ProjectModuleRow[] {
  const rows: ProjectModuleRow[] = [];
  for (const module of projectModules(template)) {
    rows.push(moduleRowOf(states, module));
  }
  return rows;
}

export function moduleStateKey(status: ProjectModuleStatus): LanguageKey {
  return `project.module.state.${status}`;
}

export function moduleBadgeClass(status: ProjectModuleStatus): string {
  return MODULE_BADGE_CLASSES[status];
}

export function moduleFraction(state: ProjectModuleState): number {
  if (state.state === 'idle') return 0;
  if (state.state === 'done') return 1;
  return state.total > 0 ? Math.min(0.99, state.done / state.total) : 0.5;
}

function addFraction(sum: number, state: ProjectModuleState): number {
  return sum + moduleFraction(state);
}

export function projectPercent(states: ProjectModuleState[]): number {
  if (states.length === 0) return 0;
  return Math.round((states.reduce(addFraction, 0) / states.length) * 100);
}

function isDone(state: ProjectModuleState): boolean {
  return state.state === 'done';
}

export function doneModuleCount(states: ProjectModuleState[]): number {
  return states.filter(isDone).length;
}

function inStage(stage: ProjectModuleStage, row: ProjectModuleRow): boolean {
  return row.module.stage === stage;
}

export function stageModuleRows(
  rows: ProjectModuleRow[],
  stage: ProjectModuleStage,
): ProjectModuleRow[] {
  return rows.filter(inStage.bind(null, stage));
}

export function templateModules(id: ProjectTemplateId): ProjectModuleId[] {
  return templateDef(id)?.modules ?? [];
}

export function isModuleAvailable(id: ProjectModuleId): boolean {
  return projectModule(id).available;
}

function isArtStyleModule(id: ProjectModuleId): boolean {
  return ART_STYLE_MODULES.includes(id);
}

export function templateUsesArtStyle(id: ProjectTemplateId): boolean {
  return templateModules(id).some(isArtStyleModule);
}

function artStyleOption(style: PromptStyle): PickerOption {
  return { value: style.id, label: style.name };
}

export function artStyleOptions(styles: PromptStyle[]): PickerOption[] {
  return styles.map(artStyleOption);
}

function isTemplateModule(template: ProjectTemplateId, module: ProjectModule): boolean {
  return module.available && templateModules(template).includes(module.id);
}

export function projectModules(template: ProjectTemplateId): ProjectModule[] {
  return PROJECT_MODULES.filter(isTemplateModule.bind(null, template));
}

export function isModuleEnabled(project: ProjectSummary, id: ProjectModuleId): boolean {
  return isTemplateModule(project.template, projectModule(id));
}

function isStateEnabled(project: ProjectSummary, state: ProjectModuleState): boolean {
  return isModuleEnabled(project, state.id);
}

export function enabledModuleStates(
  project: ProjectSummary,
  states: ProjectModuleState[],
): ProjectModuleState[] {
  return states.filter(isStateEnabled.bind(null, project));
}
