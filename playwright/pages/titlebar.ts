import type { Locator, Page } from '@playwright/test';

export class TitlebarPage {
  constructor(private readonly page: Page) {}

  get fileMenu(): Locator {
    return this.page.getByTestId('titlebar-menu-file');
  }

  get openWorkspaceItem(): Locator {
    return this.page.getByTestId('titlebar-file-open-workspace');
  }
}
