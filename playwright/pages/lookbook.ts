import type { Locator, Page } from '@playwright/test';

export class LookbookPage {
  constructor(private readonly page: Page) {}

  get addVariant(): Locator {
    return this.page.getByTestId('lb-variant-add-btn');
  }

  get closeTab(): Locator {
    return this.tab.getByTestId('editor-tab-close');
  }

  get createEntry(): Locator {
    return this.page.getByTestId('lb-entry-add-btn');
  }

  get empty(): Locator {
    return this.page.getByTestId('lb-empty');
  }

  get entryDescription(): Locator {
    return this.page.getByTestId('lb-entry-description');
  }

  get entryName(): Locator {
    return this.page.getByTestId('lb-entry-name');
  }

  get entryRows(): Locator {
    return this.page.locator('ds-unit-row[data-testid^="lb-entry-"]');
  }

  get explorerExpand(): Locator {
    return this.page.getByTestId('project-explorer-expand');
  }

  get inspectorDescription(): Locator {
    return this.page.getByTestId('lookbook-ins-description');
  }

  get inspectorName(): Locator {
    return this.page.getByTestId('lookbook-ins-name');
  }

  get moduleRow(): Locator {
    return this.page.locator('[data-testid="project-modules-row"][data-module-id="lookbook"]');
  }

  get root(): Locator {
    return this.page.getByTestId('lb-root');
  }

  get tab(): Locator {
    return this.page.locator('[data-testid="editor-tab-module"][data-tab-id$=":lookbook"]');
  }

  get variantCards(): Locator {
    return this.page.locator('[data-testid^="lb-card-"]');
  }

  get variantNames(): Locator {
    return this.page.locator('[data-testid^="lb-vname-"]');
  }
}
