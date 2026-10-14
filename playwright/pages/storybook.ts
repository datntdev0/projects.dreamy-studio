import type { Locator, Page } from '@playwright/test';

export class StorybookPage {
  constructor(private readonly page: Page) {}

  get createButton(): Locator {
    return this.page.getByTestId('stb-empty-create-btn');
  }

  get empty(): Locator {
    return this.page.getByTestId('stb-empty');
  }

  get moduleRow(): Locator {
    return this.page.locator('[data-testid="project-modules-row"][data-module-id="storybook"]');
  }

  get pipelinesButton(): Locator {
    return this.page.getByTestId('stb-empty-pipelines-btn');
  }

  get pipelinesHost(): Locator {
    return this.page.getByTestId('editor-pipelines-host');
  }

  get root(): Locator {
    return this.page.getByTestId('stb-root');
  }

  get tab(): Locator {
    return this.page.locator('[data-testid="editor-tab-module"][data-tab-id$=":storybook"]');
  }
}
