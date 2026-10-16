import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';

import { TargetLang } from './novel.models';

export type ProjectTemplateId = 'audiobook' | 'filmseries' | 'blank';

export type ProjectSrcKind = 'original' | 'translation';

export interface ProjectSummary {
  id: number;
  name: string;
  folder: string;
  template: ProjectTemplateId;
  description: string;
  artStyle: string;
  novelId: number | null;
  novelMissing: boolean;
  srcKind: ProjectSrcKind | null;
  srcLang: string | null;
  archived: boolean;
  modules: ProjectModuleId[];
  createdAt: string;
  updatedAt: string;
  openedAt: string;
}

export interface ProjectInput {
  name: string;
  template: ProjectTemplateId;
  description: string;
  artStyle: string;
  novelId: number | null;
  srcKind: ProjectSrcKind | null;
  srcLang: TargetLang | null;
}

export interface ProjectPatch {
  name?: string;
  description?: string;
  artStyle?: string;
}

export interface ProjectError {
  code: string;
  detail: string;
}

export interface ProjectTotals {
  projects: number;
  active: number;
  archived: number;
}

export type ProjectModuleId =
  'lookbook' | 'scripting' | 'world' | 'audiobook' | 'storybook' | 'canvas' | 'exporter';

export type ProjectModuleStage = 'pre' | 'prod' | 'post';

export type ProjectModuleStatus = 'idle' | 'doing' | 'done' | 'stale';

export interface ProjectModuleDef {
  id: ProjectModuleId;
  stage: ProjectModuleStage;
  icon: string;
  implemented: boolean;
}

export interface ProjectTemplateDef {
  id: ProjectTemplateId;
  icon: string;
  modules: ProjectModuleId[];
  enabled: boolean;
  requiresNovel: boolean;
  usesNovel: boolean;
}

export interface ProjectCatalog {
  modules: ProjectModuleDef[];
  templates: ProjectTemplateDef[];
}

export interface ProjectModuleState {
  id: ProjectModuleId;
  state: ProjectModuleStatus;
  done: number;
  total: number;
  note: string;
}

export const EMPTY_PROJECT_CATALOG: ProjectCatalog = { modules: [], templates: [] };

function isProjectError(value: unknown): value is ProjectError {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate['code'] === 'string' && typeof candidate['detail'] === 'string';
}

export function toProjectError(error: unknown): ProjectError {
  const payload = error instanceof DesktopIpcError ? error.cause : error;
  return isProjectError(payload) ? payload : { code: 'unknown', detail: String(payload) };
}

export function idleModuleState(id: ProjectModuleId): ProjectModuleState {
  return { id, state: 'idle', done: 0, total: 0, note: '' };
}

export function moduleStateById(
  states: ProjectModuleState[],
  id: ProjectModuleId,
): ProjectModuleState | undefined {
  for (const state of states) {
    if (state.id === id) {
      return state;
    }
  }
  return undefined;
}

export function completeModuleStates(
  ids: ProjectModuleId[],
  states: ProjectModuleState[] | null | undefined,
): ProjectModuleState[] {
  const known = states ?? [];
  const complete: ProjectModuleState[] = [];
  for (const id of ids) {
    complete.push(moduleStateById(known, id) ?? idleModuleState(id));
  }
  return complete;
}

export function projectTotals(projects: ProjectSummary[]): ProjectTotals {
  const totals: ProjectTotals = { projects: projects.length, active: 0, archived: 0 };
  for (const project of projects) {
    totals[project.archived ? 'archived' : 'active'] += 1;
  }
  return totals;
}
