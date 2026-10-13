import type { Locator, Page } from '@playwright/test';

export class LibraryImagesPage {
  constructor(private readonly page: Page) {}

  get cardNames(): Locator {
    return this.page.getByTestId('library-images-card-name-text');
  }

  get cards(): Locator {
    return this.page.getByTestId('library-images-card');
  }

  get deleteButton(): Locator {
    return this.page.getByTestId('library-image-panel-delete');
  }

  get empty(): Locator {
    return this.page.getByTestId('library-images-empty');
  }

  get emptyUpload(): Locator {
    return this.page.getByTestId('library-images-empty-upload');
  }

  get nameInput(): Locator {
    return this.page.getByTestId('library-image-panel-name');
  }

  get panelTags(): Locator {
    return this.page.getByTestId('library-image-panel-tag');
  }

  get root(): Locator {
    return this.page.getByTestId('library-images-panel');
  }

  get upload(): Locator {
    return this.page.getByTestId('library-images-upload');
  }
}
