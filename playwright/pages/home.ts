import type { Locator, Page } from '@playwright/test';

export class HomePage {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByTestId('home-panel');
  }

  get workspaceName(): Locator {
    return this.page.getByTestId('home-workspace-name');
  }
}
