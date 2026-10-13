import type { Locator, Page } from '@playwright/test';

export type TranslateMode = 'all' | 'missing' | 'range';

export class NovelTranslateDialog {
  constructor(private readonly page: Page) {}

  get overwrite(): Locator {
    return this.page.getByTestId('novel-translation-run-overwrite');
  }

  get provider(): Locator {
    return this.page.getByTestId('novel-translation-run-provider');
  }

  get providerSettings(): Locator {
    return this.page.getByTestId('novel-translation-run-settings');
  }

  get root(): Locator {
    return this.page.getByTestId('novel-translation-run-panel');
  }

  get runSummary(): Locator {
    return this.page.getByTestId('novel-translation-run-run');
  }

  get start(): Locator {
    return this.page.getByTestId('novel-translation-run-start');
  }

  mode(mode: TranslateMode): Locator {
    return this.page.locator(`[data-testid="novel-translation-run-mode"][data-mode="${mode}"]`);
  }
}
