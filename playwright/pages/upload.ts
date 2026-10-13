import type { Locator, Page } from '@playwright/test';

export class LibraryUploadDialog {
  constructor(private readonly page: Page) {}

  get collection(): Locator {
    return this.page.getByTestId('library-upload-dialog-collection');
  }

  get collectionTrigger(): Locator {
    return this.collection.getByTestId('picker-trigger');
  }

  get fileNames(): Locator {
    return this.page.getByTestId('library-upload-dialog-file-name');
  }

  get pick(): Locator {
    return this.page.getByTestId('library-upload-dialog-pick');
  }

  get rightsTrigger(): Locator {
    return this.page.getByTestId('library-upload-dialog-rights').getByTestId('picker-trigger');
  }

  get root(): Locator {
    return this.page.getByTestId('library-upload-dialog-panel');
  }

  get statusBadges(): Locator {
    return this.page.getByTestId('library-upload-dialog-status-badge');
  }

  get submit(): Locator {
    return this.page.getByTestId('library-upload-dialog-submit').getByTestId('button');
  }

  get tags(): Locator {
    return this.page.getByTestId('library-upload-dialog-tags');
  }

  get writeName(): Locator {
    return this.page.getByTestId('library-upload-dialog-write-name');
  }

  get writeText(): Locator {
    return this.page.getByTestId('library-upload-dialog-write-text');
  }

  get writeVariables(): Locator {
    return this.page.getByTestId('library-upload-dialog-write-variables');
  }

  collectionOption(label: string): Locator {
    return this.collection.getByTestId('picker-option').filter({ hasText: label });
  }

  rightsOption(value: string): Locator {
    return this.page
      .getByTestId('library-upload-dialog-rights')
      .locator(`[data-testid="picker-option"][data-value="${value}"]`);
  }
}
