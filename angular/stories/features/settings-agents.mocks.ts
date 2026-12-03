import { inject, Provider, WritableSignal } from '@angular/core';
import { AgentsService } from '@features/settings/settings.agents.service';
import { IntegrationContextService } from '@services/integration-context.service';
import {
  AgentCapability,
  AgentFeature,
  AgentFeatureSettings,
} from '@services/models/integration.models';
import { AgentInstall, AgentProvider, AgentUsage } from '@services/models/integration.models';
import { AgentUsageWindow } from '@services/models/integration.models';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60 * 1000;
const INSTALL_TICK_MS = 250;
const INSTALL_STEPS = 24;
const USAGE_DELAY_MS = 700;
const CLAUDE_SIZE = 403083424;
const CODEX_SIZE = 218274372;
const PROFILE_ROOT = 'C:\\Users\\dreamy\\AppData\\Roaming\\dreamy-studio\\agent';

export type AgentsInstallScenario = 'mixed' | 'missing' | 'downloading' | 'failed';

export type AgentsUsageScenario = 'normal' | 'limited' | 'failed';

export interface AgentsScenario {
  install?: AgentsInstallScenario;
  usage?: AgentsUsageScenario;
}

function ahead(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

function installed(version: string, totalBytes: number): AgentInstall {
  return { state: 'installed', version, receivedBytes: totalBytes, totalBytes, error: '' };
}

function missing(version: string, totalBytes: number): AgentInstall {
  return { state: 'none', version, receivedBytes: 0, totalBytes, error: '' };
}

function downloading(version: string, totalBytes: number, ratio: number): AgentInstall {
  const receivedBytes = Math.round(totalBytes * ratio);
  return { state: 'downloading', version, receivedBytes, totalBytes, error: '' };
}

function failed(version: string, totalBytes: number): AgentInstall {
  return {
    state: 'error',
    version,
    receivedBytes: 0,
    totalBytes,
    error: 'cli_windows_x64.exe has Sha512 7b46…, expected 9c1d…',
  };
}

export function agentProvider(
  overrides: Partial<AgentProvider> & Pick<AgentProvider, 'id' | 'name' | 'command'>,
): AgentProvider {
  return {
    caps: ['translation', 'knowledge', 'assistant'],
    profileEnv: null,
    profileDir: null,
    loginCommand: `${overrides.command} login`,
    canLogout: true,
    canDetectLogin: true,
    install: installed('1.0.0', CODEX_SIZE),
    version: '1.0.0',
    signedIn: true,
    account: 'reader@example.com',
    signing: false,
    status: 'ok',
    error: '',
    latencyMs: 820,
    checkedAt: '09:30:00',
    usage: null,
    usageLoading: false,
    usageError: '',
    ...overrides,
  };
}

function claude(): AgentProvider {
  return agentProvider({
    id: 'claude',
    name: 'Claude Code CLI',
    command: 'claude',
    version: '2.1.332',
    install: installed('2.1.332', CLAUDE_SIZE),
    profileEnv: 'CLAUDE_CONFIG_DIR',
    profileDir: `${PROFILE_ROOT}\\claude`,
  });
}

function codex(): AgentProvider {
  return agentProvider({
    id: 'codex',
    name: 'Codex CLI',
    command: 'codex',
    version: '0.172.0',
    install: installed('0.172.0', CODEX_SIZE),
    caps: ['knowledge', 'assistant'],
    profileEnv: 'CODEX_HOME',
    profileDir: `${PROFILE_ROOT}\\codex`,
  });
}

function withInstall(provider: AgentProvider, install: AgentInstall): AgentProvider {
  return { ...provider, install, status: 'none', signedIn: null, account: '', version: '' };
}

export function agentProviders(scenario: AgentsInstallScenario = 'mixed'): AgentProvider[] {
  switch (scenario) {
    case 'missing':
      return [
        withInstall(claude(), missing('2.1.332', CLAUDE_SIZE)),
        withInstall(codex(), missing('0.172.0', CODEX_SIZE)),
      ];
    case 'downloading':
      return [claude(), withInstall(codex(), downloading('0.172.0', CODEX_SIZE, 0.42))];
    case 'failed':
      return [claude(), withInstall(codex(), failed('0.172.0', CODEX_SIZE))];
    case 'mixed':
      return [claude(), withInstall(codex(), missing('0.172.0', CODEX_SIZE))];
  }
}

export const AGENT_PROVIDERS: AgentProvider[] = agentProviders();

export const AGENT_FEATURES: AgentFeature[] = [
  { id: 'translation', provider: 'claude', model: 'sonnet', effort: 'medium', args: '' },
  { id: 'knowledge', provider: 'claude', model: 'opus', effort: 'high', args: '--max-turns 5' },
  { id: 'assistant', provider: null, model: '', effort: null, args: '' },
];

function usageWindow(
  window: AgentUsageWindow['window'],
  usedPercent: number,
  reset: Partial<AgentUsageWindow> = {},
): AgentUsageWindow {
  return { window, group: null, usedPercent, resetsAt: null, resetsNote: null, ...reset };
}

function claudeUsage(session: number, weekly: number): AgentUsage {
  return {
    plan: null,
    checkedAtMs: Date.now(),
    windows: [
      usageWindow('session', session, { resetsNote: 'Nov 26, 2am (Asia/Ho_Chi_Minh)' }),
      usageWindow('weekly', weekly, {
        group: 'all models',
        resetsNote: 'Nov 28, 12pm (Asia/Ho_Chi_Minh)',
      }),
    ],
  };
}

function codexUsage(): AgentUsage {
  return {
    plan: 'Plus',
    checkedAtMs: Date.now(),
    windows: [
      usageWindow('session', 82, { resetsAt: ahead(3 * HOUR_MS + 5 * MINUTE_MS) }),
      usageWindow('weekly', 64, { resetsAt: ahead(3 * DAY_MS) }),
    ],
  };
}

function usageOf(scenario: AgentsScenario, id: string): AgentUsage {
  const limited = scenario.usage === 'limited';
  switch (id) {
    case 'claude':
      return limited ? claudeUsage(100, 93) : claudeUsage(27, 41);
    default:
      return codexUsage();
  }
}

interface AgentsMockState {
  scenario: AgentsScenario;
  providers: WritableSignal<AgentProvider[]>;
  timers: Map<string, ReturnType<typeof setInterval>>;
}

function patch(state: AgentsMockState, id: string, change: Partial<AgentProvider>): void {
  state.providers.update((list) =>
    list.map((item) => (item.id === id ? { ...item, ...change } : item)),
  );
}

function patchInstall(state: AgentsMockState, id: string, change: Partial<AgentInstall>): void {
  state.providers.update((list) =>
    list.map((item) =>
      item.id === id ? { ...item, install: { ...item.install, ...change } } : item,
    ),
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadUsage(state: AgentsMockState, provider: AgentProvider): Promise<void> {
  patch(state, provider.id, { usageLoading: true, usageError: '' });
  await delay(USAGE_DELAY_MS);
  if (state.scenario.usage === 'failed' && provider.id === 'codex') {
    patch(state, provider.id, {
      usageLoading: false,
      usageError: 'codex exited with code 1: /status is not available in exec mode.',
    });
    return;
  }
  patch(state, provider.id, { usageLoading: false, usage: usageOf(state.scenario, provider.id) });
}

async function refreshUsage(state: AgentsMockState): Promise<void> {
  const targets = state.providers().filter((item) => item.install.state === 'installed');
  await Promise.all(targets.map((item) => loadUsage(state, item)));
}

function stopInstall(state: AgentsMockState, id: string): void {
  clearInterval(state.timers.get(id));
  state.timers.delete(id);
}

function finishInstall(state: AgentsMockState, id: string): void {
  stopInstall(state, id);
  const provider = state.providers().find((item) => item.id === id);
  if (!provider) {
    return;
  }
  patch(state, id, {
    install: {
      ...provider.install,
      state: 'installed',
      receivedBytes: provider.install.totalBytes,
    },
    version: provider.install.version,
    status: 'ok',
    checkedAt: new Date().toLocaleTimeString(),
  });
  void loadUsage(state, provider);
}

function tickInstall(state: AgentsMockState, id: string): void {
  const provider = state.providers().find((item) => item.id === id);
  if (!provider || provider.install.state !== 'downloading') {
    stopInstall(state, id);
    return;
  }
  const { receivedBytes, totalBytes } = provider.install;
  const next = Math.min(totalBytes, receivedBytes + Math.ceil(totalBytes / INSTALL_STEPS));
  if (next >= totalBytes) {
    finishInstall(state, id);
    return;
  }
  patchInstall(state, id, { receivedBytes: next });
}

function startTicking(state: AgentsMockState, id: string): void {
  if (!state.timers.has(id)) {
    state.timers.set(id, setInterval(tickInstall.bind(null, state, id), INSTALL_TICK_MS));
  }
}

function install(state: AgentsMockState, id: string): Promise<void> {
  patchInstall(state, id, { state: 'downloading', receivedBytes: 0, error: '' });
  startTicking(state, id);
  return Promise.resolve();
}

function cancelInstall(state: AgentsMockState, id: string): Promise<void> {
  stopInstall(state, id);
  patchInstall(state, id, { state: 'none', receivedBytes: 0 });
  return Promise.resolve();
}

function updateFeature(
  list: WritableSignal<AgentFeature[]>,
  id: AgentCapability,
  change: Partial<AgentFeatureSettings>,
): Promise<void> {
  list.update((items) => items.map((item) => (item.id === id ? { ...item, ...change } : item)));
  return Promise.resolve();
}

function resumeDownloads(state: AgentsMockState): void {
  state
    .providers()
    .filter((item) => item.install.state === 'downloading')
    .forEach((item) => startTicking(state, item.id));
}

export function agentsServiceProvider(scenario: AgentsScenario = {}): Provider {
  return { provide: AgentsService, useFactory: createAgentsMock.bind(null, scenario) };
}

function createAgentsMock(scenario: AgentsScenario): Partial<AgentsService> {
  const context = inject(IntegrationContextService);
  const list = context.agentFeatures;
  const state: AgentsMockState = { scenario, providers: context.agentProviders, timers: new Map() };
  resumeDownloads(state);
  const mock: Partial<AgentsService> = {
    providers: state.providers,
    features: list,
    setFeature: updateFeature.bind(null, list),
    load: () => Promise.resolve(),
    check: () => Promise.resolve(),
    login: () => Promise.resolve(),
    logout: () => Promise.resolve(),
    install: install.bind(null, state),
    cancelInstall: cancelInstall.bind(null, state),
    refreshUsage: refreshUsage.bind(null, state),
  };
  return mock;
}
