import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';

import { provideSettings } from './features/settings/settings.provider';
import { provideTabsRefresh } from './layout/tabs.refresh';
import { routes } from './root.routes';
import { provideLanguage } from './shared/language/language.provider';
import { provideLockdown } from './shared/lockdown/lockdown.provider';
import { provideTheme } from './shared/theme/theme.provider';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideLanguage(),
    provideLockdown(),
    provideTheme(),
    provideSettings(),
    provideTabsRefresh(),
    provideRouter(routes),
  ],
};
