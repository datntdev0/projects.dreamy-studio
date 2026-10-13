import type { Locator, Page } from '@playwright/test';

export class LibraryPromptsPage {
  constructor(private readonly page: Page) {}

  get collections(): Locator {
    return this.page.getByTestId('library-prompts-table-collection');
  }

  get empty(): Locator {
    return this.page.getByTestId('library-prompts-empty');
  }

  get emptyWrite(): Locator {
    return this.page.getByTestId('library-prompts-empty-write');
  }

  get names(): Locator {
    return this.page.getByTestId('library-prompts-table-name-text');
  }

  get root(): Locator {
    return this.page.getByTestId('library-prompts-panel');
  }

  get write(): Locator {
    return this.page.getByTestId('library-prompts-write');
  }
}
