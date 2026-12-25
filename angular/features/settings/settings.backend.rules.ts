import { BadgeTone } from '@components/badge';
import { BackendServer, BackendStatus, TtsModel } from '@services/models/backend.models';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';

import { BackendCopy, BackendKind, BackendMessage } from './settings.backend.models';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const MISSING = '—';

export const BACKEND_COPY: Record<BackendKind, BackendCopy> = {
  local: {
    tabs: 'settings.backend.tabs',
    gpuNone: 'settings.backend.gpu.none',
    deviceNoGpu: 'settings.backend.device.noGpu',
    cpuWarn: 'settings.backend.model.cpuWarn',
    modelsIntro: 'settings.backend.models.intro',
    modelsEmpty: 'settings.backend.models.empty',
    note: 'settings.backend.note',
    folderHint: 'settings.backend.folder.hint',
  },
  remote: {
    tabs: 'settings.remote.tabs',
    gpuNone: 'settings.remote.gpu.none',
    deviceNoGpu: 'settings.remote.device.noGpu',
    cpuWarn: 'settings.remote.model.cpuWarn',
    modelsIntro: 'settings.remote.models.intro',
    modelsEmpty: 'settings.remote.models.empty',
    note: 'settings.remote.note',
    folderHint: 'settings.remote.folder.hint',
  },
};

const MODEL_NOTES: Record<string, LanguageKey> = {
  'vieneu-turbo': 'settings.backend.model.note.vieneuTurbo',
  'vieneu-nano': 'settings.backend.model.note.vieneuNano',
  omnivoice: 'settings.backend.model.note.omnivoice',
};

const SERVER_TONES: Record<BackendStatus, BadgeTone> = {
  running: 'success',
  starting: 'running',
  stopped: 'default',
  error: 'danger',
};

const SERVER_MODES: Record<BackendStatus, string> = {
  running: 'is-ready',
  starting: 'is-missing',
  stopped: 'is-missing',
  error: 'is-error',
};

export function modelNoteKey(id: string): LanguageKey | null {
  return MODEL_NOTES[id] ?? null;
}

export function modelVersion(model: TtsModel): string {
  const { version, installedVersion } = model;
  if (installedVersion && version && installedVersion !== version) {
    return `v${installedVersion} → v${version}`;
  }
  const current = installedVersion || version;
  return current ? `v${current}` : '';
}

export function formatUptime(startedAt: string | null, now: number): string {
  const started = startedAt ? Date.parse(startedAt) : Number.NaN;
  if (!Number.isFinite(started)) {
    return MISSING;
  }
  const elapsed = Math.max(0, now - started);
  const days = Math.floor(elapsed / DAY_MS);
  const hours = Math.floor((elapsed % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((elapsed % HOUR_MS) / MINUTE_MS);
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export function formatVram(vramMb: number): string {
  return String(Math.round((vramMb / 1024) * 10) / 10);
}

export function isBackendUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
  } catch {
    return false;
  }
}

export function message(
  key: LanguageKey,
  tone: BackendMessage['tone'],
  busy = false,
  params?: LanguageParams,
): BackendMessage {
  return { key, tone, busy, params };
}

export function orMissing(value: string): string {
  return value || MISSING;
}

export function serverTone(server: BackendServer): BadgeTone {
  return SERVER_TONES[server.status];
}

export function serverMode(server: BackendServer): string {
  return SERVER_MODES[server.status];
}

export function serverUptime(server: BackendServer): string {
  return server.status === 'running' ? formatUptime(server.startedAt, Date.now()) : MISSING;
}

export function timeOf(checkedAt: string, locale: string): string {
  const time = Date.parse(checkedAt);
  return Number.isFinite(time) ? new Date(time).toLocaleTimeString(locale) : checkedAt;
}

export function healthMessage(server: BackendServer, locale: string): BackendMessage {
  return message('settings.backend.msg.ok', 'ok', false, {
    ms: server.latencyMs ?? 0,
    time: timeOf(server.checkedAt, locale),
  });
}
