import { NovelSummary, WireKnowledge } from '@services/models/novel.models';
import { ProjectSummary } from '@services/models/project.models';
import type { Decorator } from '@storybook/angular-vite';

import { AUDIOBOOK_CLOUD_ACCOUNTS } from './audiobook.fixtures';
import { audiobookHandlers } from './audiobook.mocks';
import { CanvasVariant } from './canvas.fixtures';
import { canvasHandlers } from './canvas.mocks';
import { EncoderVariant } from './encoder.fixtures';
import { encoderHandlers } from './encoder.mocks';
import { lookbookHandlers } from './lookbook.mocks';
import { knowledgeScreenHandlers } from './novel-knowledge.mocks';
import { PROJECT_FIXTURES, PROJECT_NOVELS, projectCoverFor } from './project-management.fixtures';
import { projectModuleStatesFor } from './project-management.fixtures';
import { IpcHandlers, withScreen } from './screen.mocks';
import { createScriptingState, scriptingHandlers } from './scripting.mocks';
import { storyboardHifiHandlers } from './storyboard.hifi.mocks';
import { storyboardHandlers } from './storyboard.mocks';

const ANALYZED_CHAPTERS = [1, 2];

const NO_ASSETS = { image: 0, sound: 0, video: 0, prompt: 0, voice: 0 };

const SHELL_HANDLERS: IpcHandlers = {
  app_info: () => ({ name: 'Dreamy Studio', version: '0.0.0' }),
  workspace_current: () => ({ name: 'Dreamy Studio', path: String.raw`D:\Dreamy Studio` }),
  library_summary: () => ({ assets: NO_ASSETS, unfiled: NO_ASSETS }),
};

export type ProjectModuleMock =
  'scripting' | 'audiobook' | 'canvas' | 'storyboard' | 'lookbook' | 'video';

export const ALL_PROJECT_MODULES: ProjectModuleMock[] = ['scripting', 'audiobook', 'canvas'];

export interface ProjectScenario {
  empty?: boolean;
  /** Module backends to mock; audiobook implies scripting because it reads the script. */
  modules?: ProjectModuleMock[];
  canvasVariant?: CanvasVariant;
  encoderVariant?: EncoderVariant;
}

function findProject(projects: ProjectSummary[], id: number): ProjectSummary | undefined {
  for (const project of projects) {
    if (project.id === id) {
      return project;
    }
  }
  return undefined;
}

function patchedProject(projects: ProjectSummary[], args: Record<string, unknown>): ProjectSummary {
  const project = findProject(projects, Number(args['id'])) as ProjectSummary;
  return { ...project, ...(args['patch'] as Partial<ProjectSummary>) };
}

function projectHandlers(projects: ProjectSummary[]): IpcHandlers {
  return {
    project_list: () => projects,
    project_open: (args) => findProject(projects, Number(args['id'])),
    project_update: (args) => patchedProject(projects, args),
    project_modules: (args) => projectModuleStatesFor(Number(args['projectId'])),
    project_cover_get: (args) => projectCoverFor(Number(args['id'])),
  };
}

function novelHandlers(base: IpcHandlers, empty: boolean): IpcHandlers {
  return {
    novel_list: (args) =>
      empty ? [] : [...(base['novel_list'](args) as NovelSummary[]), ...PROJECT_NOVELS],
  };
}

function analyzedOnly(wire: WireKnowledge): WireKnowledge {
  const analyzed = Object.fromEntries(
    Object.entries(wire.analyzed).filter(([seq]) => ANALYZED_CHAPTERS.includes(Number(seq))),
  );
  return { ...wire, analyzed };
}

function knowledgeHandlers(source: IpcHandlers): IpcHandlers {
  return {
    novel_knowledge_get: (args) =>
      analyzedOnly(source['novel_knowledge_get'](args) as WireKnowledge),
  };
}

function scriptedModuleHandlers(base: IpcHandlers, modules: ProjectModuleMock[]): IpcHandlers {
  const audiobook = modules.includes('audiobook');
  if (!audiobook && !modules.includes('scripting')) {
    return knowledgeHandlers(base);
  }
  const scriptingState = createScriptingState();
  const scripting = scriptingHandlers(base, scriptingState);
  return {
    ...scripting,
    ...(audiobook ? audiobookHandlers(scriptingState, scripting['project_modules'], base) : {}),
    ...knowledgeHandlers(scripting),
  };
}

function storyboardModule(): IpcHandlers {
  return { ...storyboardHandlers(), ...storyboardHifiHandlers() };
}

function moduleHandlers(
  base: IpcHandlers,
  modules: ProjectModuleMock[],
  scenario: ProjectScenario,
): IpcHandlers {
  const canvasVariant = scenario.canvasVariant;
  const scripted = scriptedModuleHandlers(base, modules);
  const fallback = { ...base, ...scripted };
  return {
    ...scripted,
    ...(modules.includes('canvas') ? canvasHandlers(canvasVariant, fallback) : {}),
    ...(modules.includes('storyboard') ? storyboardModule() : {}),
    ...(modules.includes('lookbook') ? lookbookHandlers(fallback) : {}),
    ...(modules.includes('video') ? encoderHandlers(scenario.encoderVariant) : {}),
  };
}

export function projectScreenHandlers(scenario: ProjectScenario = {}): IpcHandlers {
  const empty = scenario.empty === true;
  const base = knowledgeScreenHandlers({ chapters: !empty });
  return {
    ...base,
    ...SHELL_HANDLERS,
    ...novelHandlers(base, empty),
    ...projectHandlers(empty ? [] : PROJECT_FIXTURES),
    ...moduleHandlers(base, scenario.modules ?? ALL_PROJECT_MODULES, scenario),
  };
}

export function withProjects(scenario: ProjectScenario = {}): { decorators: Decorator[] } {
  return withScreen(projectScreenHandlers(scenario), AUDIOBOOK_CLOUD_ACCOUNTS);
}
