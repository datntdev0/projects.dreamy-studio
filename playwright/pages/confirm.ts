import type { Locator, Page } from '@playwright/test';

export class ConfirmDialog {
  constructor(private readonly page: Page) {}

  get accept(): Locator {
    return this.page.getByTestId('dialog-host-accept');
  }

  get acknowledge(): Locator {
    return this.page.getByTestId('dialog-host-acknowledge');
  }

  get root(): Locator {
    return this.page.getByTestId('dialog-host-panel');
  }
}
