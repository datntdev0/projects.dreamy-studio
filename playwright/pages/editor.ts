import type { Locator, Page } from '@playwright/test';

export class NovelEditorDialog {
  constructor(private readonly page: Page) {}

  get cards(): Locator {
    return this.page.getByTestId('novel-editor-card');
  }

  get confirm(): Locator {
    return this.page.getByTestId('novel-editor-confirm');
  }

  get merge(): Locator {
    return this.page.getByTestId('novel-editor-merge');
  }

  get mergeApply(): Locator {
    return this.page.getByTestId('novel-editor-merge-apply');
  }

  get mergeTarget(): Locator {
    return this.mergeTargetHost.getByTestId('picker-trigger');
  }

  get nameInput(): Locator {
    return this.page.getByTestId('novel-editor-name');
  }

  get preview(): Locator {
    return this.page.getByTestId('novel-editor-preview');
  }

  get root(): Locator {
    return this.page.getByTestId('novel-editor-panel');
  }

  private get mergeTargetHost(): Locator {
    return this.page.getByTestId('novel-editor-merge-target');
  }

  card(name: string): Locator {
    return this.cards.filter({ hasText: name });
  }

  mergeTargetOption(name: string): Locator {
    return this.mergeTargetHost.getByTestId('picker-option').filter({ hasText: name });
  }

  select(name: string): Locator {
    return this.card(name).getByTestId('novel-editor-select');
  }
}
