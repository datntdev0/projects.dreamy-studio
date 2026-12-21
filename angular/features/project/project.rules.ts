import { PickerOption } from '@components/picker';
import { idleModuleState, moduleStateById } from '@services/models/project.models';
import { ProjectCatalog, ProjectModuleDef, ProjectModuleId } from '@services/models/project.models';
import { ProjectModuleStage, ProjectModuleState } from '@services/models/project.models';
import { ProjectModuleStatus, ProjectPatch, ProjectSummary } from '@services/models/project.models';
import { ProjectTemplateDef, ProjectTemplateId } from '@services/models/project.models';
import { PromptStyle } from '@services/models/prompt.models';
import { LanguageKey } from '@shared/language/language.models';

import { ProjectField, ProjectFilters, ProjectModule, ProjectModuleRow } from './project.models';
import { ProjectStatus, ProjectTemplate } from './project.models';

const ART_STYLE_MODULES: ProjectModuleId[] = ['lookbook', 'storybook'];

const FALLBACK_ICON = 'folder';

const FALLBACK_TEMPLATE: ProjectTemplateId = 'blank';

export const PROJECT_MODULE_STAGES: ProjectModuleStage[] = ['pre', 'prod', 'post'];

const MODULE_BADGE_CLASSES: Record<ProjectModuleStatus, string> = {
  idle: '',
  doing: 'badge-running',
  done: 'badge-success',
  stale: 'badge-warning',
};

function isEnabledTemplate(template: ProjectTemplateDef): boolean {
  return template.enabled;
}

function toProjectTemplate(def: ProjectTemplateDef): ProjectTemplate {
  return {
    ...def,
    labelKey: `project.template.${def.id}`,
    blurbKey: `project.template.${def.id}.blurb`,
  };
}

export function catalogTemplates(catalog: ProjectCatalog): ProjectTemplate[] {
  return catalog.templates.map(toProjectTemplate);
}

export function templateDef(
  catalog: ProjectCatalog,
  id: ProjectTemplateId,
): ProjectTemplateDef | null {
  for (const template of catalog.templates) {
    if (template.id === id) {
      return template;
    }
  }
  return null;
}

export function isTemplateEnabled(catalog: ProjectCatalog, id: ProjectTemplateId): boolean {
  return templateDef(catalog, id)?.enabled ?? false;
}

export function templateRequiresNovel(catalog: ProjectCatalog, id: ProjectTemplateId): boolean {
  return templateDef(catalog, id)?.requiresNovel ?? false;
}

export function templateUsesNovel(catalog: ProjectCatalog, id: ProjectTemplateId): boolean {
  return templateDef(catalog, id)?.usesNovel ?? false;
}

export function defaultTemplate(catalog: ProjectCatalog): ProjectTemplateId {
  return catalog.templates.find(isEnabledTemplate)?.id ?? FALLBACK_TEMPLATE;
}

function fallbackModule(id: ProjectModuleId): ProjectModuleDef {
  return { id, stage: 'pre', icon: FALLBACK_ICON, implemented: true };
}

function moduleDef(catalog: ProjectCatalog, id: ProjectModuleId): ProjectModuleDef {
  for (const module of catalog.modules) {
    if (module.id === id) {
      return module;
    }
  }
  return fallbackModule(id);
}

export function moduleLabelKey(id: ProjectModuleId): ProjectModule['labelKey'] {
  return `project.module.${id}`;
}

export function projectModule(catalog: ProjectCatalog, id: ProjectModuleId): ProjectModule {
  return {
    ...moduleDef(catalog, id),
    labelKey: moduleLabelKey(id),
    blurbKey: `project.module.${id}.blurb`,
  };
}

export function moduleIcon(catalog: ProjectCatalog, id: ProjectModuleId): string {
  return moduleDef(catalog, id).icon;
}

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

export function copyName(
  nameAt: (index: number) => string,
  isTaken: (name: string) => boolean,
): string {
  let index = 1;
  let name = nameAt(index);
  while (isTaken(name)) {
    index += 1;
    name = nameAt(index);
  }
  return name;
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

export function templateIcon(catalog: ProjectCatalog, id: ProjectTemplateId): string {
  return templateDef(catalog, id)?.icon ?? FALLBACK_ICON;
}

export function templateKey(id: ProjectTemplateId): LanguageKey {
  return `project.template.${id}`;
}

export function projectCode(id: number): string {
  return `PRJ-${String(id).padStart(4, '0')}`;
}

export function moduleRows(
  catalog: ProjectCatalog,
  project: ProjectSummary,
  states: ProjectModuleState[],
): ProjectModuleRow[] {
  const rows: ProjectModuleRow[] = [];
  for (const id of project.modules) {
    const state = moduleStateById(states, id) ?? idleModuleState(id);
    rows.push({ module: projectModule(catalog, id), state });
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

function isArtStyleModule(id: ProjectModuleId): boolean {
  return ART_STYLE_MODULES.includes(id);
}

export function templateUsesArtStyle(catalog: ProjectCatalog, id: ProjectTemplateId): boolean {
  return templateDef(catalog, id)?.modules.some(isArtStyleModule) ?? false;
}

function artStyleOption(style: PromptStyle): PickerOption {
  return { value: style.id, label: style.name };
}

export function artStyleOptions(styles: PromptStyle[]): PickerOption[] {
  return styles.map(artStyleOption);
}

export function isModuleEnabled(project: ProjectSummary, id: ProjectModuleId): boolean {
  return project.modules.includes(id);
}
