import type { Locator, Page } from '@playwright/test';

export class LibraryPage {
  constructor(private readonly page: Page) {}

  get collectionCreate(): Locator {
    return this.page.getByTestId('library-explorer-collection-create');
  }

  get collectionDelete(): Locator {
    return this.page.getByTestId('library-collection-panel-delete');
  }

  get collectionEmpty(): Locator {
    return this.page.getByTestId('library-explorer-empty');
  }

  get collectionError(): Locator {
    return this.page.getByTestId('library-explorer-collection-error');
  }

  get collectionInput(): Locator {
    return this.page.getByTestId('library-explorer-collection-input');
  }

  get collectionNames(): Locator {
    return this.page.getByTestId('library-explorer-collection-name');
  }

  get collectionPanelName(): Locator {
    return this.page.getByTestId('library-collection-panel-name');
  }

  get explorer(): Locator {
    return this.page.getByTestId('library-management-explorer');
  }

  get imagesCount(): Locator {
    return this.page.getByTestId('library-explorer-images-count');
  }

  get imagesNode(): Locator {
    return this.page.getByTestId('library-explorer-images');
  }

  get promptsCount(): Locator {
    return this.page.getByTestId('library-explorer-prompts-count');
  }

  get promptsNode(): Locator {
    return this.page.getByTestId('library-explorer-prompts');
  }

  get railItem(): Locator {
    return this.page.locator('[data-testid="railbar-item"][data-rail="library"]');
  }

  collectionNode(name: string): Locator {
    return this.collectionNames.filter({ hasText: name });
  }
}
