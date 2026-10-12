import type { Locator, Page } from '@playwright/test';

export class SplashPage {
  constructor(private readonly page: Page) {}

  get firstRun(): Locator {
    return this.page.getByTestId('splash-first-run');
  }

  get openWorkspace(): Locator {
    return this.page.getByTestId('splash-open-workspace');
  }

  get root(): Locator {
    return this.page.getByTestId('splash-page');
  }

  get version(): Locator {
    return this.page.getByTestId('splash-version');
  }
}
