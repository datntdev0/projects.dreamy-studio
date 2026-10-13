import type { Locator, Page } from '@playwright/test';

export class ProjectCreateDialog {
  constructor(private readonly page: Page) {}

  get nameInput(): Locator {
    return this.page.getByTestId('project-create-name-input');
  }

  get novel(): Locator {
    return this.page.getByTestId('project-create-novel-select');
  }

  get novelTrigger(): Locator {
    return this.novel.getByTestId('picker-trigger');
  }

  get root(): Locator {
    return this.page.getByTestId('project-create-dialog-panel');
  }

  get submit(): Locator {
    return this.page.getByTestId('project-create-submit').getByTestId('button');
  }

  novelOption(label: string): Locator {
    return this.novel.getByTestId('picker-option').filter({ hasText: label });
  }
}
