import { effect, EnvironmentProviders, inject, provideAppInitializer } from '@angular/core';
import { untracked } from '@angular/core';
import { SettingsStoreService } from '@services/settings-store.service';
import { WorkspaceContextService } from '@services/workspace-context.service';

import { AgentsService } from './settings.agents.service';
import { BackendService } from './settings.backend.service';
import { CloudService } from './settings.cloud.service';
import { SettingsLoader } from './settings.models';
import { RemoteBackendService } from './settings.remote.service';
import { SettingsService } from './settings.service';

export function provideSettings(): EnvironmentProviders {
  return provideAppInitializer(initSettings);
}

function initSettings(): Promise<void> {
  const store = inject(SettingsStoreService);
  const context = inject(WorkspaceContextService);
  const loaders = injectLoaders();
  effect(reloadOnWorkspace.bind(null, store, loaders, context));
  return loadAll(store, loaders);
}

function injectLoaders(): SettingsLoader[] {
  return [
    inject(SettingsService),
    inject(AgentsService),
    inject(BackendService),
    inject(RemoteBackendService),
    inject(CloudService),
  ];
}

async function loadAll(store: SettingsStoreService, loaders: SettingsLoader[]): Promise<void> {
  await store.whenWritten();
  await Promise.all(loaders.map(runLoader));
}

function runLoader(loader: SettingsLoader): Promise<void> {
  return loader.load();
}

function reloadOnWorkspace(
  store: SettingsStoreService,
  loaders: SettingsLoader[],
  context: WorkspaceContextService,
): void {
  if (context.current()) {
    void untracked(loadAll.bind(null, store, loaders));
  }
}
