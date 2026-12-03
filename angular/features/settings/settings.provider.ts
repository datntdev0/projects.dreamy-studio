import { effect, EnvironmentProviders, inject, provideAppInitializer } from '@angular/core';
import { untracked } from '@angular/core';
import { WorkspaceContextService } from '@services/workspace-context.service';

import { SettingsService } from './settings.service';

export function provideSettings(): EnvironmentProviders {
  return provideAppInitializer(initSettings);
}

function initSettings(): Promise<void> {
  const settings = inject(SettingsService);
  const context = inject(WorkspaceContextService);
  effect(reloadOnWorkspace.bind(null, settings, context));
  return settings.load();
}

function reloadOnWorkspace(settings: SettingsService, context: WorkspaceContextService): void {
  if (context.current()) {
    void untracked(settings.load.bind(settings));
  }
}
