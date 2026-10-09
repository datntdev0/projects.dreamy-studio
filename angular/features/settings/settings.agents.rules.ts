import { BadgeTone } from '@components/badge';
import { DownloadState } from '@services/models/backend.models';
import { AgentProvider } from '@services/models/integration.models';
import { LanguageKey } from '@shared/language/language.models';

export interface AgentsMessage {
  key: LanguageKey;
  tone: 'ok' | 'warn' | 'mute';
  params?: Record<string, string | number>;
}

const INSTALL_STATUS: Record<Exclude<DownloadState, 'installed'>, [BadgeTone, LanguageKey]> = {
  none: ['default', 'common.notInstalled'],
  downloading: ['running', 'common.downloading'],
  error: ['danger', 'settings.agents.status.installFailed'],
};

const CHECK_TONES: Record<string, BadgeTone> = {
  none: 'default',
  checking: 'running',
  ok: 'success',
  error: 'danger',
};

const CHECK_KEYS: Record<string, LanguageKey> = {
  none: 'settings.cloud.status.notChecked',
  checking: 'settings.cloud.status.checking',
  ok: 'common.ready',
  error: 'common.error',
};

function installStatus(provider: AgentProvider): [BadgeTone, LanguageKey] | null {
  const state = provider.install.state;
  return state === 'installed' ? null : INSTALL_STATUS[state];
}

export function agentStatusTone(provider: AgentProvider): BadgeTone {
  const install = installStatus(provider);
  if (install) {
    return install[0];
  }
  return provider.signedIn === false ? 'warning' : CHECK_TONES[provider.status];
}

export function agentStatusKey(provider: AgentProvider): LanguageKey {
  const install = installStatus(provider);
  if (install) {
    return install[1];
  }
  return provider.signedIn === false
    ? 'settings.agents.status.notSignedIn'
    : CHECK_KEYS[provider.status];
}

export function agentMessage(provider: AgentProvider): AgentsMessage {
  if (provider.status === 'checking') {
    return { key: 'settings.agents.msg.checking', tone: 'mute' };
  }
  if (provider.signing) {
    return { key: 'settings.agents.msg.waiting', tone: 'mute' };
  }
  if (provider.signedIn === false) {
    return { key: 'settings.agents.msg.needSignIn', tone: 'warn' };
  }
  if (provider.status === 'ok') {
    return {
      key: 'settings.agents.msg.ok',
      tone: 'ok',
      params: { ms: provider.latencyMs, time: provider.checkedAt },
    };
  }
  if (provider.status === 'error') {
    return { key: 'settings.agents.msg.failed', tone: 'warn' };
  }
  return { key: 'settings.agents.msg.unchecked', tone: 'mute' };
}

export function agentMode(provider: AgentProvider): string {
  if (installStatus(provider)) {
    return 'is-missing';
  }
  if (provider.signedIn === false) {
    return 'is-login';
  }
  const modes: Record<string, string> = { ok: 'is-ready', error: 'is-error' };
  return modes[provider.status] ?? '';
}
