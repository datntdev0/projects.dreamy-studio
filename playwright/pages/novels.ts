import type { Locator, Page } from '@playwright/test';

export class NovelsPage {
  constructor(private readonly page: Page) {}

  get cards(): Locator {
    return this.page.getByTestId('novel-list-card');
  }

  get deleteButton(): Locator {
    return this.page.getByTestId('novel-panel-delete');
  }

  get empty(): Locator {
    return this.page.getByTestId('novel-list-empty-none');
  }

  get importButton(): Locator {
    return this.page.getByTestId('novel-list-empty-import');
  }

  get railItem(): Locator {
    return this.page.locator('[data-testid="railbar-item"][data-rail="novels"]');
  }

  get root(): Locator {
    return this.page.getByTestId('novel-list');
  }

  get tab(): Locator {
    return this.page.locator('[data-testid="editor-tab-novels"]');
  }
}
