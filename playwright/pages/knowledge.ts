import type { Locator, Page } from '@playwright/test';

export type KnowledgeTab = 'graph' | 'list' | 'review';

export class NovelKnowledgePage {
  constructor(private readonly page: Page) {}

  get analyzeButton(): Locator {
    return this.page.getByTestId('novel-knowledge-analyze');
  }

  get empty(): Locator {
    return this.page.getByTestId('novel-knowledge-empty');
  }

  get emptyAnalyzeButton(): Locator {
    return this.page.getByTestId('novel-knowledge-empty-analyze');
  }

  get explorerItem(): Locator {
    return this.page.getByTestId('novel-explorer-knowledge');
  }

  get langPicker(): Locator {
    return this.langHost.getByTestId('picker-trigger');
  }

  get listCount(): Locator {
    return this.page.getByTestId('novel-knowledge-list-count');
  }

  get listRows(): Locator {
    return this.page.getByTestId('novel-knowledge-list-row');
  }

  get listSearch(): Locator {
    return this.page.getByTestId('novel-knowledge-list-search');
  }

  get reviewCount(): Locator {
    return this.page.getByTestId('novel-knowledge-review-count');
  }

  get reviewEmpty(): Locator {
    return this.page.getByTestId('novel-knowledge-review-empty');
  }

  get reviewIssues(): Locator {
    return this.page.getByTestId('novel-knowledge-review-issue');
  }

  get reviewMerge(): Locator {
    return this.page.getByTestId('novel-knowledge-review-merge');
  }

  get root(): Locator {
    return this.page.getByTestId('novel-knowledge');
  }

  private get langHost(): Locator {
    return this.page.getByTestId('novel-knowledge-lang');
  }

  langOption(value: string): Locator {
    return this.langHost
      .getByTestId('picker-option')
      .and(this.page.locator(`[data-value="${value}"]`));
  }

  listRow(name: string): Locator {
    return this.listRows.filter({ has: this.page.getByText(name, { exact: true }) });
  }

  menuAction(action: string): Locator {
    return this.page.locator(`[data-testid="datatable-menu-item"][data-action="${action}"]`);
  }

  reviewIssue(rule: string): Locator {
    return this.page.locator(`[data-testid="novel-knowledge-review-issue"][data-rule="${rule}"]`);
  }

  rowMenu(name: string): Locator {
    return this.listRow(name).getByTestId('datatable-row-menu');
  }

  tab(tab: KnowledgeTab): Locator {
    return this.page.locator(`[data-testid="novel-knowledge-tab"][data-tab="${tab}"]`);
  }
}
