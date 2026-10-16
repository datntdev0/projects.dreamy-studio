import { ComponentFixture } from '@angular/core/testing';
import { ChapterRow, NovelSummary } from '@services/models/novel.models';
import { ProjectCatalog, ProjectInput, ProjectModuleState } from '@services/models/project.models';
import { ProjectPatch, ProjectSummary, ProjectTemplateId } from '@services/models/project.models';
import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';

import { flush } from './dom';
import { FakeIpc } from './fake-ipc';
import { enterWorkspace, NOVEL, replyNovelWorkspace, translationByTarget } from './novel-fixtures';
import { CHAPTER } from './novel-fixtures';
import { createTestWorld, TestWorld } from './world';

type Args = Record<string, unknown> | undefined;

export const ALPHA_PROJECT_ID = 1;

export const BETA_PROJECT_ID = 2;

export const GAMMA_PROJECT_ID = 3;

export const NEW_PROJECT_ID = 100;

export const DEFAULT_STYLE_ID = 'anime';

export const OTHER_STYLE_ID = 'chibi-2d';

const AUDIOBOOK_MODULES = ['scripting', 'lookbook', 'audiobook', 'storybook', 'exporter'] as const;

const STAMP_BASE = Date.UTC(2026, 11, 1, 10, 0, 0);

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
      modules: [...AUDIOBOOK_MODULES],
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
      modules: [...AUDIOBOOK_MODULES],
      enabled: true,
      requiresNovel: false,
      usesNovel: false,
    },
  ],
};

export interface ProjectWorld extends TestWorld {
  projects: FakeProjects;
}

export interface ProjectWorldOptions {
  chapters?: ChapterRow[];
  novels?: NovelSummary[];
  projects?: ProjectSummary[];
}

function stampAt(minutes: number): string {
  return new Date(STAMP_BASE + minutes * 60_000).toISOString();
}

function hasId(id: number, project: ProjectSummary): boolean {
  return project.id === id;
}

function failure(command: string, code: string, detail: string): DesktopIpcError {
  return new DesktopIpcError(command, { code, detail });
}

function idsOf(args: Args): number[] {
  return (args?.['ids'] as number[]).map(Number);
}

function modulesOf(template: ProjectTemplateId): ProjectSummary['modules'] {
  return [...(PROJECT_CATALOG.templates.find((def) => def.id === template)?.modules ?? [])];
}

export function projectRow(id: number, name: string, partial: Partial<ProjectSummary> = {}) {
  const row: ProjectSummary = {
    id,
    name,
    folder: `projects/${id}`,
    template: 'audiobook',
    description: `${name} description`,
    artStyle: DEFAULT_STYLE_ID,
    novelId: null,
    novelMissing: false,
    srcKind: null,
    srcLang: null,
    archived: false,
    modules: modulesOf('audiobook'),
    createdAt: stampAt(0),
    updatedAt: stampAt(id),
    openedAt: stampAt(0),
    ...partial,
  };
  return row;
}

export function defaultProjects(): ProjectSummary[] {
  return [
    projectRow(ALPHA_PROJECT_ID, 'Alpha Audiobook', {
      novelId: NOVEL.id,
      srcKind: 'original',
      srcLang: 'ZH',
      updatedAt: stampAt(30),
    }),
    projectRow(BETA_PROJECT_ID, 'Beta Story', { archived: true, updatedAt: stampAt(20) }),
    projectRow(GAMMA_PROJECT_ID, 'Gamma Tale', { updatedAt: stampAt(10) }),
  ];
}

export class FakeProjects {
  readonly rows: ProjectSummary[];
  private clock = 60;
  private nextId = NEW_PROJECT_ID;

  constructor(
    readonly ipc: FakeIpc,
    seed: ProjectSummary[],
  ) {
    this.rows = seed.map((row) => ({ ...row }));
    this.register();
  }

  row(id: number): ProjectSummary | undefined {
    return this.rows.find(hasId.bind(null, id));
  }

  private archive(args: Args): void {
    const archived = Boolean(args?.['archived']);
    for (const id of idsOf(args)) {
      const row = this.row(id);
      if (row) {
        row.archived = archived;
      }
    }
  }

  private create(args: Args): ProjectSummary {
    const input = args?.['input'] as ProjectInput;
    const id = this.nextId++;
    const created = projectRow(id, input.name, {
      template: input.template,
      description: input.description,
      artStyle: input.artStyle,
      novelId: input.novelId,
      srcKind: input.srcKind,
      srcLang: input.srcLang,
      modules: modulesOf(input.template),
      updatedAt: this.tick(),
    });
    this.rows.unshift(created);
    return { ...created };
  }

  private open(args: Args): ProjectSummary {
    const row = this.require('project_open', Number(args?.['id']));
    row.openedAt = this.tick();
    return { ...row };
  }

  private remove(args: Args): number {
    let removed = 0;
    for (const id of idsOf(args)) {
      const row = this.row(id);
      if (row) {
        this.rows.splice(this.rows.indexOf(row), 1);
        removed += 1;
      }
    }
    return removed;
  }

  private require(command: string, id: number): ProjectSummary {
    const row = this.row(id);
    if (!row) {
      throw failure(command, 'not_found', `project ${id} does not exist`);
    }
    return row;
  }

  private tick(): string {
    this.clock += 1;
    return stampAt(this.clock);
  }

  private update(args: Args): ProjectSummary {
    const row = this.require('project_update', Number(args?.['id']));
    Object.assign(row, args?.['patch'] as ProjectPatch, { updatedAt: this.tick() });
    return { ...row };
  }

  private list(): ProjectSummary[] {
    return this.rows.map((row) => ({ ...row }));
  }

  private register(): void {
    this.ipc
      .reply('project_catalog_get', PROJECT_CATALOG)
      .reply('project_cover_get', null)
      .reply('project_image_count', 0)
      .on('project_modules', this.modules.bind(this))
      .on('project_list', this.list.bind(this))
      .on('project_create', this.create.bind(this))
      .on('project_update', this.update.bind(this))
      .on('project_archive', this.archive.bind(this))
      .on('project_delete', this.remove.bind(this))
      .on('project_open', this.open.bind(this));
  }

  private modules(): ProjectModuleState[] {
    return [];
  }
}

export function createProjectWorld(options: ProjectWorldOptions = {}): ProjectWorld {
  const ipc = replyNovelWorkspace(
    new FakeIpc(),
    options.novels ?? [NOVEL],
    options.chapters ?? [CHAPTER],
  )
    .reply('prompt_defaults_get', [])
    .reply('prompt_templates_get', null)
    .reply('prompt_styles_get', {
      defaultId: DEFAULT_STYLE_ID,
      styles: [
        { id: DEFAULT_STYLE_ID, text: 'anime look', avoid: '' },
        { id: OTHER_STYLE_ID, text: 'chibi look', avoid: '' },
      ],
    })
    .on('novel_translation_get', translationByTarget);
  const projects = new FakeProjects(ipc, options.projects ?? defaultProjects());
  return { ...createTestWorld(ipc), projects };
}

export async function enterProjects(fixtures: ComponentFixture<unknown>[]): Promise<void> {
  for (const fixture of fixtures) {
    await flush(fixture);
  }
  await enterWorkspace();
  for (const fixture of fixtures) {
    await flush(fixture);
  }
}
