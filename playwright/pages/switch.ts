import type { Locator, Page } from '@playwright/test';

export class SwitchDialog {
  constructor(private readonly page: Page) {}

  get openFolder(): Locator {
    return this.page.getByTestId('switch-open-folder');
  }

  get root(): Locator {
    return this.page.getByTestId('switch-dialog');
  }
}
