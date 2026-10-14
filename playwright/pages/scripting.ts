import type { Locator, Page } from '@playwright/test';

export class ScriptingPage {
  constructor(private readonly page: Page) {}

  get blocks(): Locator {
    return this.page.locator('[data-testid^="sc-blk-"]');
  }

  get closeTab(): Locator {
    return this.tab.getByTestId('editor-tab-close');
  }

  get emptyStart(): Locator {
    return this.page.getByTestId('sc-empty-start-btn');
  }

  get explorerExpand(): Locator {
    return this.page.getByTestId('project-explorer-expand');
  }

  get moduleRow(): Locator {
    return this.page.locator('[data-testid="project-modules-row"][data-module-id="scripting"]');
  }

  get presetBadge(): Locator {
    return this.page.getByTestId('sc-preset-badge');
  }

  get root(): Locator {
    return this.page.getByTestId('sc-root');
  }

  get tab(): Locator {
    return this.page.locator('[data-testid="editor-tab-module"][data-tab-id$=":scripting"]');
  }

  get texts(): Locator {
    return this.page.locator('[data-testid^="sc-text-"]');
  }
}
