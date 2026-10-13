import type { Locator, Page } from '@playwright/test';

export class NovelImportDialog {
  constructor(private readonly page: Page) {}

  get check(): Locator {
    return this.page.getByTestId('novel-import-check');
  }

  get display(): Locator {
    return this.page.getByTestId('novel-import-display');
  }

  get fileName(): Locator {
    return this.page.getByTestId('novel-import-file-name');
  }

  get next(): Locator {
    return this.page.getByTestId('novel-import-next');
  }

  get pick(): Locator {
    return this.page.getByTestId('novel-import-pick');
  }

  get resultOk(): Locator {
    return this.page.getByTestId('novel-import-result-ok');
  }

  get root(): Locator {
    return this.page.getByTestId('novel-import');
  }

  get submit(): Locator {
    return this.page.getByTestId('novel-import-submit');
  }

  get title(): Locator {
    return this.page.getByTestId('novel-import-title');
  }
}
