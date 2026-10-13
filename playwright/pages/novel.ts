import type { Locator, Page } from '@playwright/test';

export class NovelPage {
  constructor(private readonly page: Page) {}

  get chapterRows(): Locator {
    return this.page.getByTestId('novel-chapter-row');
  }

  get chapters(): Locator {
    return this.page.getByTestId('novel-chapters');
  }

  get chapterTitles(): Locator {
    return this.page.getByTestId('novel-chapter-title');
  }

  get langPicker(): Locator {
    return this.page.getByTestId('novel-toolbar-lang');
  }

  get reader(): Locator {
    return this.page.getByTestId('novel-reader');
  }

  get readerParagraphs(): Locator {
    return this.page.getByTestId('novel-reader-para');
  }

  get readerTitle(): Locator {
    return this.page.getByTestId('novel-reader-title');
  }

  get readerTranslatedParagraphs(): Locator {
    return this.page.getByTestId('novel-reader-para-tr');
  }

  get readModeButton(): Locator {
    return this.page.getByTestId('novel-reader-mode-read');
  }

  get rowMenuButton(): Locator {
    return this.page.getByTestId('datatable-row-menu');
  }

  get tab(): Locator {
    return this.page.getByTestId('editor-tab-novel');
  }

  get toolbarBack(): Locator {
    return this.page.getByTestId('novel-toolbar-back');
  }

  get writeModeButton(): Locator {
    return this.page.getByTestId('novel-reader-mode-write');
  }

  get writer(): Locator {
    return this.page.getByTestId('novel-writer-body');
  }

  get writeState(): Locator {
    return this.page.getByTestId('novel-reader-write-state');
  }

  langOption(value: string): Locator {
    return this.page.locator(`[data-testid="picker-option"][data-value="${value}"]`);
  }

  menuAction(action: string): Locator {
    return this.page.locator(`[data-testid="datatable-menu-item"][data-action="${action}"]`);
  }
}
