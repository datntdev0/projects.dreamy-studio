import type { Locator, Page } from '@playwright/test';

export class ProjectsPage {
  constructor(private readonly page: Page) {}

  get archiveButton(): Locator {
    return this.page.getByTestId('project-panel-archive');
  }

  get cards(): Locator {
    return this.page.getByTestId('project-list-card');
  }

  get createButton(): Locator {
    return this.page.getByTestId('project-list-empty-create');
  }

  get deleteButton(): Locator {
    return this.page.getByTestId('project-panel-delete');
  }

  get descriptionInput(): Locator {
    return this.page.getByTestId('project-panel-description-input');
  }

  get empty(): Locator {
    return this.page.getByTestId('project-list-empty-none');
  }

  get nameInput(): Locator {
    return this.page.getByTestId('project-panel-name-input');
  }

  get railItem(): Locator {
    return this.page.locator('[data-testid="railbar-item"][data-rail="projects"]');
  }

  get root(): Locator {
    return this.page.getByTestId('project-list');
  }

  get sourceList(): Locator {
    return this.page.getByTestId('project-panel-source-list');
  }
}
