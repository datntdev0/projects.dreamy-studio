import type { Locator, Page } from '@playwright/test';

export class NovelSearchPanel {
  constructor(private readonly page: Page) {}

  get hits(): Locator {
    return this.page.getByTestId('novel-search-hit');
  }

  get input(): Locator {
    return this.page.getByTestId('novel-search-input');
  }

  get summary(): Locator {
    return this.page.getByTestId('novel-search-summary');
  }

  get tab(): Locator {
    return this.page.locator('[data-testid="inspector-tab"][data-tab="search"]');
  }
}
