import type { Locator, Page } from '@playwright/test';

export class AudiobookPage {
  constructor(private readonly page: Page) {}

  get editButtons(): Locator {
    return this.page.locator('[data-testid^="ab-edit-"]');
  }

  get moduleRow(): Locator {
    return this.page.locator('[data-testid="project-modules-row"][data-module-id="audiobook"]');
  }

  get playButtons(): Locator {
    return this.segments.locator('[data-testid^="ab-play-"]');
  }

  get root(): Locator {
    return this.page.getByTestId('ab-root');
  }

  get segments(): Locator {
    return this.page.locator('[data-testid^="ab-seg-"]');
  }

  get segmentTexts(): Locator {
    return this.page.getByTestId('audiobook-segment-text');
  }

  get tab(): Locator {
    return this.page.locator('[data-testid="editor-tab-module"][data-tab-id$=":audiobook"]');
  }
}
