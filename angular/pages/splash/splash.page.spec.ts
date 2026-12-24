import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RecentWorkspace } from '@services/models/workspace.models';
import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';
import { LanguageService } from '@shared/language/language.service';
import { describe, expect, it } from 'vitest';

import { routes } from '../../root.routes';
import { Deferred, deferred } from '../../testing/deferred';
import { all, eventually, find, flush, press, states, text } from '../../testing/dom';
import { FakeIpc, provideFakeIpc } from '../../testing/fake-ipc';
import { SplashPage } from './splash.page';

interface World {
  ipc: FakeIpc;
  language: LanguageService;
  setupRun: Deferred<unknown>;
  startupRun: Deferred<unknown>;
}

const APP_INFO = { name: 'Dreamy Studio', version: '1.2.3' };
const SETUP_READY = { result: 'ready' };
const SETUP_PAUSED = { result: 'paused' };

const SNAPSHOT_JSON = JSON.stringify({
  kind: 'snapshot',
  status: 'running',
  items: [
    {
      id: 'python',
      group: 'runtime',
      version: '3.12.10',
      state: 'downloading',
      received: 0,
      total: 100,
    },
    { id: 'ffmpeg', group: 'toolbox', version: '9.1', state: 'pending', received: 0, total: 300 },
  ],
});
const PROGRESS_JSON = '{"kind":"progress","id":"python","received":50,"total":100,"speed":8}';
const STEP_RUNNING_JSON = '{"kind":"step","id":"application","state":"running"}';

const RECENT: RecentWorkspace[] = [
  {
    path: 'C:/workspaces/novels',
    name: 'novels',
    lastOpenedAt: '2026-12-01T10:00:00Z',
    status: 'ok',
    projectCount: 2,
  },
  {
    path: 'C:/workspaces/stories',
    name: 'stories',
    lastOpenedAt: '2026-11-01T10:00:00Z',
    status: 'ok',
    projectCount: 0,
  },
];

function backendEvent(world: World, json: string): void {
  world.ipc.emit(JSON.parse(json));
}

function createWorld(): World {
  const ipc = new FakeIpc();
  const setupRun = deferred<unknown>();
  const startupRun = deferred<unknown>();
  ipc
    .reply('app_info', APP_INFO)
    .reply('recent_list', [])
    .reply('workspace_measure', 4096)
    .on('setup_run', () => setupRun.promise)
    .on('startup_run', () => startupRun.promise);
  TestBed.configureTestingModule({ providers: [provideFakeIpc(ipc), provideRouter(routes)] });
  const language = TestBed.inject(LanguageService);
  language.setLanguage('en');
  return { ipc, language, setupRun, startupRun };
}

async function open(): Promise<ComponentFixture<SplashPage>> {
  const fixture = TestBed.createComponent(SplashPage);
  await flush(fixture);
  return fixture;
}

async function reachWorkspaceList(
  world: World,
  fixture: ComponentFixture<SplashPage>,
): Promise<void> {
  world.setupRun.resolve(SETUP_READY);
  world.startupRun.resolve(null);
  await eventually(fixture, () => expect(find(fixture, 'splash-page')).not.toBeNull());
}

function startupFailure(code: string): DesktopIpcError {
  return new DesktopIpcError('startup_run', { step: 'backend', code, detail: '' });
}

function setupFailure(code: string): DesktopIpcError {
  return new DesktopIpcError('setup_run', { code, detail: '' });
}

describe('SplashPage', () => {
  describe('while the runtime downloads', () => {
    it('shows the progress of every item', async () => {
      const world = createWorld();
      const fixture = await open();

      backendEvent(world, SNAPSHOT_JSON);
      backendEvent(world, PROGRESS_JSON);
      await flush(fixture);

      expect(find(fixture, 'setup-page')).not.toBeNull();
      expect(text(fixture, 'setup-card-title')).toBe(
        world.language.translate('setup.title.running'),
      );
      expect(text(fixture, 'setup-card-percent')).toBe('12%');
      expect(states(fixture, 'setup-card-item')).toEqual(['downloading', 'pending']);
      expect(find(fixture, 'splash-page')).toBeNull();
    });

    it('pauses the download and resumes it', async () => {
      const world = createWorld();
      const fixture = await open();
      backendEvent(world, SNAPSHOT_JSON);
      await flush(fixture);

      await press(fixture, 'setup-card-pause');
      world.setupRun.resolve(SETUP_PAUSED);
      await eventually(fixture, () =>
        expect(find(fixture, 'setup-card-body')?.dataset['status']).toBe('paused'),
      );
      world.ipc.reply('setup_run', SETUP_PAUSED);
      await press(fixture, 'setup-card-resume');

      expect(world.ipc.called('setup_pause')).toBe(1);
      expect(world.ipc.called('setup_run')).toBe(2);
    });

    it('offers a retry and an offline package when the network is down', async () => {
      const world = createWorld();
      const fixture = await open();

      world.setupRun.reject(setupFailure('offline'));
      await eventually(fixture, () =>
        expect(find(fixture, 'setup-card-body')?.dataset['status']).toBe('offline'),
      );
      await press(fixture, 'setup-card-retry');

      expect(find(fixture, 'setup-card-offline')).not.toBeNull();
      expect(find(fixture, 'setup-card-offline-import')).not.toBeNull();
      expect(world.ipc.called('setup_run')).toBe(2);
    });

    it('explains why the download failed', async () => {
      const world = createWorld();
      const fixture = await open();

      world.setupRun.reject(setupFailure('checksum'));

      await eventually(fixture, () =>
        expect(text(fixture, 'setup-card-error')).toBe(
          world.language.translate('setup.error.checksum'),
        ),
      );
    });
  });

  describe('while the application starts', () => {
    it('follows the startup steps once the setup is ready', async () => {
      const world = createWorld();
      const fixture = await open();

      world.setupRun.resolve(SETUP_READY);
      await eventually(fixture, () => expect(find(fixture, 'startup-page')).not.toBeNull());
      backendEvent(world, STEP_RUNNING_JSON);

      await eventually(fixture, () =>
        expect(states(fixture, 'steps-card-step')).toEqual(['running', 'pending', 'pending']),
      );
      expect(find(fixture, 'setup-page')).toBeNull();
    });

    it('recovers from a startup failure with retry', async () => {
      const world = createWorld();
      const fixture = await open();
      world.setupRun.resolve(SETUP_READY);
      world.startupRun.reject(startupFailure('backend_timeout'));
      await eventually(fixture, () => expect(find(fixture, 'startup-retry')).not.toBeNull());

      expect(text(fixture, 'steps-card-error')).toBe(
        world.language.translate('loading.cause.backend_timeout'),
      );
      expect(find(fixture, 'startup-logs')).not.toBeNull();
      expect(find(fixture, 'startup-quit')).not.toBeNull();

      world.ipc.reply('startup_run', null);
      await press(fixture, 'startup-retry');

      await eventually(fixture, () => expect(find(fixture, 'splash-page')).not.toBeNull());
    });
  });

  describe('once the application is ready', () => {
    it('shows the first-run welcome when no workspace was opened before', async () => {
      const world = createWorld();
      const fixture = await open();

      await reachWorkspaceList(world, fixture);

      expect(text(fixture, 'splash-version')).toBe('V1.2.3');
      expect(find(fixture, 'splash-first-run')).not.toBeNull();
      expect(find(fixture, 'setup-page')).toBeNull();
      expect(find(fixture, 'startup-page')).toBeNull();
    });

    it('lists the recent workspaces and marks the last used one', async () => {
      const world = createWorld();
      world.ipc.reply('recent_list', RECENT);
      const fixture = await open();

      await reachWorkspaceList(world, fixture);

      await eventually(fixture, () => expect(all(fixture, 'recent-row')).toHaveLength(2));
      expect(all(fixture, 'recent-row-name').map((row) => row.textContent?.trim())).toEqual([
        expect.stringContaining('novels'),
        expect.stringContaining('stories'),
      ]);
      expect(all(fixture, 'recent-last-used')).toHaveLength(1);
      expect(find(fixture, 'splash-first-run')).toBeNull();
    });

    it('starts loading the workspace picked from the folder dialog', async () => {
      const world = createWorld();
      const loading = deferred<unknown>();
      world.ipc
        .reply('folder_pick', 'C:/workspaces/novels')
        .on('workspace_load', () => loading.promise);
      const fixture = await open();
      await reachWorkspaceList(world, fixture);

      await press(fixture, 'splash-open-workspace');

      await eventually(fixture, () => expect(find(fixture, 'loading-page')).not.toBeNull());
      expect(world.ipc.lastArgs('workspace_load')).toMatchObject({ path: 'C:/workspaces/novels' });
      expect(text(fixture, 'steps-card-path')).toBe('C:/workspaces/novels');
    });
  });
});
