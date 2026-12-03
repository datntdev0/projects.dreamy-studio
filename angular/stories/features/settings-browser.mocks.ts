import { inject, Provider, signal, WritableSignal } from '@angular/core';
import { BrowserSessionService } from '@features/settings/settings.browser.service';
import { IntegrationContextService } from '@services/integration-context.service';
import { BrowserSessionView } from '@services/models/integration.models';

const CHECK_DELAY_MS = 1200;
const CHECKED_AGO_MS = 120_000;

export const GOOGLE_FLOW_SESSION: BrowserSessionView = {
  id: 'google-flow',
  name: 'Google Flow',
  site: 'flow.google.com',
  services: ['image'],
  runtime: { state: 'installed', version: '22.12.0', receivedBytes: 0, totalBytes: 0, error: '' },
  running: true,
  status: 'signedIn',
  accountHint: 'd•••@outlook.com',
  models: ['nb-2.1', 'nb-pro', 'nb-2-lite'],
  checkedAt: Date.now() - CHECKED_AGO_MS,
  error: '',
  showWindow: false,
};

type SessionList = WritableSignal<BrowserSessionView[]>;

function patchSession(list: SessionList, id: string, change: Partial<BrowserSessionView>): void {
  list.update((items) => items.map((item) => (item.id === id ? { ...item, ...change } : item)));
}

function installRuntime(list: SessionList, id: string): Promise<void> {
  patchSession(list, id, { runtime: { ...GOOGLE_FLOW_SESSION.runtime } });
  return Promise.resolve();
}

function connectSession(
  awaiting: WritableSignal<string[]>,
  list: SessionList,
  id: string,
): Promise<void> {
  patchSession(list, id, { running: true, status: 'signedOut' });
  awaiting.set([id]);
  return Promise.resolve();
}

function finishCheck(list: SessionList, id: string): void {
  patchSession(list, id, {
    status: 'signedIn',
    accountHint: GOOGLE_FLOW_SESSION.accountHint,
    models: GOOGLE_FLOW_SESSION.models,
    checkedAt: Date.now(),
  });
}

function checkSession(list: SessionList, id: string): Promise<void> {
  patchSession(list, id, { status: 'checking', error: '' });
  setTimeout(finishCheck.bind(null, list, id), CHECK_DELAY_MS);
  return Promise.resolve();
}

function disconnectSession(list: SessionList, id: string): Promise<void> {
  patchSession(list, id, {
    running: false,
    status: 'none',
    accountHint: '',
    models: [],
    checkedAt: null,
  });
  return Promise.resolve();
}

function setShowWindow(list: SessionList, id: string, show: boolean): Promise<void> {
  patchSession(list, id, { showWindow: show });
  return Promise.resolve();
}

export function browserSessionServiceProvider(): Provider {
  return { provide: BrowserSessionService, useFactory: createBrowserSessionMock };
}

function createBrowserSessionMock(): Partial<BrowserSessionService> {
  const list = inject(IntegrationContextService).browserSessions;
  const awaiting = signal<string[]>([]);
  const mock: Partial<BrowserSessionService> = {
    sessions: list,
    busy: signal<string[]>([]),
    awaitingSignIn: awaiting,
    load: () => Promise.resolve(),
    install: installRuntime.bind(null, list),
    cancelInstall: () => Promise.resolve(),
    connect: connectSession.bind(null, awaiting, list),
    check: checkSession.bind(null, list),
    openWindow: () => Promise.resolve(),
    disconnect: disconnectSession.bind(null, list),
    setShowWindow: setShowWindow.bind(null, list),
  };
  return mock;
}
