import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TtsModel } from '@services/models/backend.models';
import { AgentCliView, AgentInstall, AgentProbe } from '@services/models/integration.models';
import { DEFAULT_MAX_PIPELINES, DEFAULT_MAX_TASKS } from '@services/models/settings.models';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deferred } from '../../../testing/deferred';
import { eventually, find, flush, press, text } from '../../../testing/dom';
import { FakeIpc } from '../../../testing/fake-ipc';
import { lastToast } from '../../../testing/toasts';
import { createTestWorld, TestWorld } from '../../../testing/world';
import { AgentsService } from '../settings.agents.service';
import { BackendService } from '../settings.backend.service';
import { SettingsDialogsService } from '../settings.dialogs.service';
import { SettingsSectionId } from '../settings.models';
import { SettingsDialog } from './settings.dialog';

interface TtsWorld extends TestWorld {
  models: TtsModel[];
  onDownload: Partial<TtsModel>;
}

const THEME_STORAGE_KEY = 'dreamy-studio.theme';

const POLL_TIMEOUT_MS = 4000;

const POLL_INTERVAL_MS = 100;

const CLAUDE_ID = 'claude';

const CLAUDE_VERSION = '2.1.332';

const CLAUDE_ACCOUNT = 'mock.agent@example.com';

const INSTALL_TOTAL_BYTES = 400_000_000;

const MODEL_ID = 'vieneu-turbo';

const MODEL_TOTAL_BYTES = 400_000_000;

const NOT_INSTALLED: AgentInstall = {
  state: 'none',
  receivedBytes: 0,
  totalBytes: 0,
  error: '',
  version: '',
};

const INSTALLED: AgentInstall = {
  state: 'installed',
  receivedBytes: INSTALL_TOTAL_BYTES,
  totalBytes: INSTALL_TOTAL_BYTES,
  error: '',
  version: CLAUDE_VERSION,
};

const CLAUDE_PROBE: AgentProbe = {
  id: CLAUDE_ID,
  version: CLAUDE_VERSION,
  ok: true,
  signedIn: true,
  account: CLAUDE_ACCOUNT,
  error: '',
  latencyMs: 12,
  checkedAtMs: 1,
};

const CLAUDE_VIEW: AgentCliView = {
  id: CLAUDE_ID,
  name: 'Claude',
  command: 'claude',
  caps: ['translation'],
  profileEnv: null,
  profileDir: null,
  loginCommand: 'claude login',
  canLogout: true,
  canDetectLogin: true,
  install: NOT_INSTALLED,
  probe: null,
};

function applyCancel(world: TtsWorld): void {
  world.models = world.models.map((model) => ({ ...model, state: 'none', receivedBytes: 0 }));
}

function applyDownload(world: TtsWorld): void {
  world.models = world.models.map((model) => ({ ...model, ...world.onDownload }));
}

async function chooseTheme(
  fixture: ComponentFixture<SettingsDialog>,
  label: string,
): Promise<void> {
  const options = Array.from(
    find(fixture, 'settings-general-theme')?.querySelectorAll('button') ?? [],
  );
  const option = options.find((button) => button.textContent?.trim() === label);
  if (!option) {
    throw new Error(`no theme option ${label}`);
  }
  option.click();
  await flush(fixture);
}

function claudeTestId(suffix: string): string {
  return `settings-agents-${CLAUDE_ID}-${suffix}`;
}

function createAgentsWorld(): TestWorld {
  const ipc = new FakeIpc()
    .reply('agent_get', { providers: [CLAUDE_VIEW], features: [] })
    .reply('agent_probe', CLAUDE_PROBE);
  return createTestWorld(ipc);
}

function createTtsWorld(models: TtsModel[]): TtsWorld {
  const ipc = new FakeIpc();
  const world: TtsWorld = { ...createTestWorld(ipc), models, onDownload: {} };
  ipc
    .reply('backend_status', { server: { status: 'running', port: 8765 } })
    .on('backend_model_list', () => world.models)
    .on('backend_model_download', applyDownload.bind(null, world))
    .on('backend_model_cancel', applyCancel.bind(null, world));
  return world;
}

function eventuallyPolled(
  fixture: ComponentFixture<SettingsDialog>,
  assertion: () => void,
): Promise<void> {
  return vi.waitFor(
    () => {
      fixture.detectChanges();
      assertion();
    },
    { timeout: POLL_TIMEOUT_MS, interval: POLL_INTERVAL_MS },
  );
}

function installPercent(fixture: ComponentFixture<SettingsDialog>): string | null | undefined {
  return find(fixture, claudeTestId('install-progress'))
    ?.querySelector('[role="progressbar"]')
    ?.getAttribute('aria-valuenow');
}

function modelOf(change: Partial<TtsModel> = {}): TtsModel {
  return {
    id: MODEL_ID,
    name: 'VieNeu TTS v3 Turbo',
    source: 'pnnbao-ump/VieNeu-TTS-v3-Turbo',
    languages: ['vi'],
    cloning: true,
    gpuRecommended: false,
    sources: [],
    presets: [],
    license: 'apache-2.0',
    commercialUse: true,
    version: '',
    installedVersion: '',
    state: 'none',
    receivedBytes: 0,
    totalBytes: MODEL_TOTAL_BYTES,
    error: '',
    ...change,
  };
}

function modelPercent(fixture: ComponentFixture<SettingsDialog>): string | null | undefined {
  return find(fixture, modelTestId('progress-bar'))?.getAttribute('aria-valuenow');
}

function modelTestId(suffix: string): string {
  return `settings-backend-model-${MODEL_ID}-${suffix}`;
}

async function open(section: SettingsSectionId): Promise<ComponentFixture<SettingsDialog>> {
  const fixture = TestBed.createComponent(SettingsDialog);
  TestBed.inject(SettingsDialogsService).openDialog(section);
  await flush(fixture);
  return fixture;
}

async function openAgents(): Promise<ComponentFixture<SettingsDialog>> {
  await TestBed.inject(AgentsService).load();
  return open('agents');
}

async function openModels(): Promise<ComponentFixture<SettingsDialog>> {
  await TestBed.inject(BackendService).load();
  const fixture = await open('backend');
  await press(fixture, 'tab-models');
  return fixture;
}

function pressedTheme(fixture: ComponentFixture<SettingsDialog>): string[] {
  const options = Array.from(
    find(fixture, 'settings-general-theme')?.querySelectorAll('button') ?? [],
  );
  return options
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent?.trim() ?? '');
}

describe('SettingsDialog appearance', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('applies, remembers and saves the light theme', async () => {
    const world = createTestWorld(new FakeIpc());
    const fixture = await open('general');
    expect(pressedTheme(fixture)).toEqual(['Dark']);

    await chooseTheme(fixture, 'Light');

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(pressedTheme(fixture)).toEqual(['Light']);
    await eventually(fixture, () => expect(world.ipc.called('settings_general_save')).toBe(1));
    expect(world.ipc.lastArgs('window_background_set')).toEqual({ theme: 'light' });
    expect(world.ipc.lastArgs('settings_general_save')).toEqual({
      general: {
        language: 'en',
        theme: 'light',
        pipelines: { maxPipelines: DEFAULT_MAX_PIPELINES, maxTasks: DEFAULT_MAX_TASKS },
      },
    });
  });

  it('switches back to the dark theme and saves the latest choice', async () => {
    const world = createTestWorld(new FakeIpc());
    const fixture = await open('general');

    await chooseTheme(fixture, 'Light');
    await chooseTheme(fixture, 'Dark');

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(pressedTheme(fixture)).toEqual(['Dark']);
    await eventually(fixture, () => expect(world.ipc.called('settings_general_save')).toBe(2));
    expect(world.ipc.lastArgs('window_background_set')).toEqual({ theme: 'dark' });
    expect(world.ipc.lastArgs('settings_general_save')).toMatchObject({
      general: { theme: 'dark' },
    });
  });

  it('warns when the theme could not be saved', async () => {
    const world = createTestWorld(new FakeIpc().fail('settings_general_save', 'Disk is full'));
    const fixture = await open('general');

    await chooseTheme(fixture, 'Light');

    await eventually(fixture, () => expect(lastToast(world.toasts)?.tone).toBe('danger'));
    expect(lastToast(world.toasts)?.message).toBe(
      world.language.translate('settings.general.saveFailed'),
    );
  });
});

describe('SettingsDialog agent CLI download', () => {
  it('shows the download progress and then the signed-in agent', async () => {
    const world = createAgentsWorld();
    const install = deferred<AgentInstall>();
    world.ipc.on('agent_install', () => install.promise);
    const fixture = await openAgents();
    expect(text(fixture, claudeTestId('badge'))).toBe('Not installed');

    await press(fixture, claudeTestId('install'));
    expect(find(fixture, claudeTestId('install'))).toBeNull();
    expect(installPercent(fixture)).toBe('0');
    world.ipc.emit({ receivedBytes: INSTALL_TOTAL_BYTES / 4, totalBytes: INSTALL_TOTAL_BYTES });
    await flush(fixture);
    expect(installPercent(fixture)).toBe('25');
    install.resolve(INSTALLED);

    await eventually(fixture, () =>
      expect(text(fixture, claudeTestId('account'))).toBe(CLAUDE_ACCOUNT),
    );
    expect(world.ipc.lastArgs('agent_install')).toMatchObject({ id: CLAUDE_ID });
    expect(world.ipc.lastArgs('agent_probe')).toEqual({ id: CLAUDE_ID });
    expect(find(fixture, claudeTestId('install-progress'))).toBeNull();
    expect(text(fixture, claudeTestId('version'))).toBe(`v${CLAUDE_VERSION}`);
    expect(text(fixture, claudeTestId('badge'))).toBe('Ready');
  });

  it('reports a failed download and installs on retry', async () => {
    const world = createAgentsWorld();
    world.ipc.fail('agent_install', 'Connection reset');
    const fixture = await openAgents();

    await press(fixture, claudeTestId('install'));

    await eventually(fixture, () =>
      expect(text(fixture, claudeTestId('install-error'))).toBe('Connection reset'),
    );
    expect(find(fixture, claudeTestId('install-retry'))).not.toBeNull();
    expect(find(fixture, claudeTestId('install-progress'))).toBeNull();
    world.ipc.reply('agent_install', INSTALLED);

    await press(fixture, claudeTestId('install-retry'));

    await eventually(fixture, () =>
      expect(text(fixture, claudeTestId('account'))).toBe(CLAUDE_ACCOUNT),
    );
    expect(world.ipc.called('agent_install')).toBe(2);
    expect(find(fixture, claudeTestId('install-error'))).toBeNull();
  });

  it('stops a running download and offers it again', async () => {
    const world = createAgentsWorld();
    const install = deferred<AgentInstall>();
    world.ipc.on('agent_install', () => install.promise);
    const fixture = await openAgents();
    await press(fixture, claudeTestId('install'));

    await press(fixture, claudeTestId('install-cancel'));
    install.resolve(NOT_INSTALLED);

    expect(world.ipc.lastArgs('agent_install_cancel')).toEqual({ id: CLAUDE_ID });
    await eventually(fixture, () => expect(find(fixture, claudeTestId('install'))).not.toBeNull());
    expect(find(fixture, claudeTestId('install-progress'))).toBeNull();
    expect(find(fixture, claudeTestId('install-error'))).toBeNull();
    expect(world.ipc.called('agent_probe')).toBe(0);
  });
});

describe('SettingsDialog TTS model download', () => {
  it('follows the download by polling until the model is installed', async () => {
    const world = createTtsWorld([modelOf()]);
    const fixture = await openModels();
    expect(text(fixture, modelTestId('badge'))).toBe('Not installed');
    world.onDownload = { state: 'downloading' };

    await press(fixture, modelTestId('download'));
    expect(world.ipc.lastArgs('backend_model_download')).toEqual({ id: MODEL_ID });
    expect(modelPercent(fixture)).toBe('0');
    const listed = world.ipc.called('backend_model_list');
    world.models = [modelOf({ state: 'downloading', receivedBytes: MODEL_TOTAL_BYTES / 4 })];

    await eventuallyPolled(fixture, () => expect(modelPercent(fixture)).toBe('25'));
    expect(world.ipc.called('backend_model_list')).toBeGreaterThan(listed);
    world.models = [modelOf({ state: 'installed', receivedBytes: MODEL_TOTAL_BYTES })];

    await eventuallyPolled(fixture, () =>
      expect(find(fixture, modelTestId('remove'))).not.toBeNull(),
    );
    expect(find(fixture, modelTestId('progress'))).toBeNull();
    expect(find(fixture, modelTestId('download'))).toBeNull();
    expect(text(fixture, modelTestId('badge'))).toBe('Installed');
  });

  it('warns and offers the download again when the request is rejected', async () => {
    const world = createTtsWorld([modelOf()]);
    world.ipc.fail('backend_model_download', 'Backend is offline');
    const fixture = await openModels();

    await press(fixture, modelTestId('download'));

    await eventually(fixture, () => expect(lastToast(world.toasts)?.tone).toBe('danger'));
    expect(lastToast(world.toasts)?.message).toBe('Backend is offline');
    expect(find(fixture, modelTestId('download'))).not.toBeNull();
    expect(find(fixture, modelTestId('progress'))).toBeNull();
  });

  it('shows the failure of a download and installs on retry', async () => {
    const world = createTtsWorld([modelOf()]);
    const fixture = await openModels();
    world.onDownload = { state: 'error', error: 'Checksum mismatch for model.onnx' };

    await press(fixture, modelTestId('download'));

    await eventually(fixture, () =>
      expect(text(fixture, modelTestId('error'))).toBe('Checksum mismatch for model.onnx'),
    );
    expect(find(fixture, modelTestId('download'))).toBeNull();
    expect(find(fixture, modelTestId('retry'))).not.toBeNull();
    world.onDownload = { state: 'installed', receivedBytes: MODEL_TOTAL_BYTES, error: '' };

    await press(fixture, modelTestId('retry'));

    await eventually(fixture, () => expect(find(fixture, modelTestId('remove'))).not.toBeNull());
    expect(world.ipc.called('backend_model_download')).toBe(2);
    expect(find(fixture, modelTestId('error'))).toBeNull();
    expect(find(fixture, modelTestId('retry'))).toBeNull();
  });

  it('cancels a running download and offers it again', async () => {
    const world = createTtsWorld([
      modelOf({ state: 'downloading', receivedBytes: (MODEL_TOTAL_BYTES * 2) / 5 }),
    ]);
    const fixture = await openModels();
    expect(modelPercent(fixture)).toBe('40');

    await press(fixture, modelTestId('cancel'));

    expect(world.ipc.lastArgs('backend_model_cancel')).toEqual({ id: MODEL_ID });
    await eventually(fixture, () => expect(find(fixture, modelTestId('download'))).not.toBeNull());
    expect(find(fixture, modelTestId('progress'))).toBeNull();
    expect(text(fixture, modelTestId('badge'))).toBe('Not installed');
  });
});
