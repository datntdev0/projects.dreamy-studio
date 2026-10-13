import type { Locator, Page } from '@playwright/test';

export type AnalyzeMode = 'all' | 'missing' | 'range';

export class NovelAnalyzeDialog {
  constructor(private readonly page: Page) {}

  get langPicker(): Locator {
    return this.langHost.getByTestId('picker-trigger');
  }

  get provider(): Locator {
    return this.page.getByTestId('novel-knowledge-analyze-provider');
  }

  get root(): Locator {
    return this.page.getByTestId('novel-analyze-panel');
  }

  get runSummary(): Locator {
    return this.page.getByTestId('novel-analyze-run');
  }

  get start(): Locator {
    return this.page.getByTestId('novel-analyze-start');
  }

  private get langHost(): Locator {
    return this.page.getByTestId('novel-analyze-lang');
  }

  langOption(value: string): Locator {
    return this.langHost
      .getByTestId('picker-option')
      .and(this.page.locator(`[data-value="${value}"]`));
  }

  mode(mode: AnalyzeMode): Locator {
    return this.page.locator(`[data-testid="novel-analyze-mode"][data-mode="${mode}"]`);
  }
}
