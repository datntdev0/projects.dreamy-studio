import { EnvironmentProviders, inject, provideAppInitializer, Provider } from '@angular/core';
import { SettingsService } from '@features/settings/settings.service';
import { CloudAccount } from '@services/models/integration.models';
import { SettingsView } from '@services/models/settings.models';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { LanguageService } from '@shared/language/language.service';
import { noop } from '@shared/utils/noop';
import { applicationConfig, type Decorator } from '@storybook/angular-vite';

import { integrationContextProvider } from '../features/integration.mocks';
import { APP_INFO, CURRENT_WORKSPACE } from '../features/mocks';
import { agentsServiceProvider } from '../features/settings-agents.mocks';
import { backendServiceProvider } from '../features/settings-backend.mocks';
import { browserSessionServiceProvider } from '../features/settings-browser.mocks';
import { cloudServiceProvider } from '../features/settings-cloud.mocks';

export type IpcHandlers = Record<string, (args: Record<string, unknown>) => unknown>;

const SETTINGS: SettingsView = {
  dataDir: 'C:\\Users\\dreamy\\AppData\\Roaming\\dreamy-studio',
  file: 'settings.json',
  keyStore: { secure: true, portable: false },
  general: {},
  layout: { explorerOpen: true, inspectorOpen: true, bottomOpen: true, rightTab: 'inspector' },
};

const PROMPT_STYLES = {
  defaultId: 'xianxia-anime',
  styles: [
    { id: 'anime', text: 'Japanese anime, cel-shading, clean line art', avoid: '' },
    { id: 'xianxia-anime', text: 'Chinese xianxia anime concept art, clean line art', avoid: '' },
    {
      id: 'donghua-3d',
      text: 'Chinese 3D donghua style, cinematic rim lighting',
      avoid: '2D flat',
    },
  ],
};

export function baseHandlers(): IpcHandlers {
  return {
    app_info: () => APP_INFO,
    workspace_current: () => CURRENT_WORKSPACE,
    settings_get: () => SETTINGS,
    prompt_defaults_get: () => [],
    prompt_styles_get: () => PROMPT_STYLES,
    prompt_templates_get: () => null,
    prompt_templates_save: () => undefined,
    skill_defaults_get: () => [],
    skill_versions_get: () => ({ versions: [], active: {} }),
    skill_versions_save: () => undefined,
  };
}

export function ipcProvider(handlers: IpcHandlers): Provider {
  const mock: Partial<DesktopIpcService> = {
    invoke: <TResult>(command: string, args: Record<string, unknown> = {}): Promise<TResult> =>
      Promise.resolve(
        (handlers[command]?.(args) ?? (command.endsWith('_list') ? [] : undefined)) as TResult,
      ),
    channel: <TMessage>(onMessage: (message: TMessage) => void) => ({ emit: onMessage }) as never,
    mediaUrl: (_scheme: string, path: string) => path,
    onEvent: () => Promise.resolve(noop),
  };
  return { provide: DesktopIpcService, useValue: mock };
}

async function startup(): Promise<void> {
  const settings = inject(SettingsService);
  const workspace = inject(WorkspaceContextService);
  inject(LanguageService).init();
  await settings.load();
  await workspace.restore();
}

export function screenProviders(
  handlers: IpcHandlers,
  accounts?: CloudAccount[],
): Array<Provider | EnvironmentProviders> {
  return [
    ipcProvider(handlers),
    integrationContextProvider({ cloudAccounts: accounts }),
    agentsServiceProvider(),
    backendServiceProvider(),
    cloudServiceProvider(),
    browserSessionServiceProvider(),
    provideAppInitializer(startup),
  ];
}

export function withScreen(
  handlers: IpcHandlers,
  accounts?: CloudAccount[],
): { decorators: Decorator[] } {
  return { decorators: [applicationConfig({ providers: screenProviders(handlers, accounts) })] };
}
