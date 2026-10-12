import type { Locator, Page } from '@playwright/test';

export class SetupPage {
  constructor(private readonly page: Page) {}

  get downloadingItems(): Locator {
    return this.page.locator('[data-testid="setup-card-item"][data-state="downloading"]');
  }

  get root(): Locator {
    return this.page.getByTestId('setup-page');
  }
}
