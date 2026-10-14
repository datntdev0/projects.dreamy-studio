import type { Locator, Page } from '@playwright/test';

export class AssistantPage {
  constructor(private readonly page: Page) {}

  get aiChoice(): Locator {
    return this.page.getByTestId('sc-empty-ai-btn');
  }

  get composerField(): Locator {
    return this.page.getByTestId('assistant-field');
  }

  get panel(): Locator {
    return this.page.getByTestId('assistant-panel');
  }

  get recent(): Locator {
    return this.page.getByTestId('assistant-recent');
  }

  get send(): Locator {
    return this.page.getByTestId('assistant-send');
  }

  get start(): Locator {
    return this.page.getByTestId('assistant-start');
  }
}
