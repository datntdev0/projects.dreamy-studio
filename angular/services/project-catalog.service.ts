import { inject, Injectable, signal } from '@angular/core';

import { EMPTY_PROJECT_CATALOG, ProjectCatalog } from './models/project.models';
import { ProjectStoreService } from './project-store.service';

@Injectable({ providedIn: 'root' })
export class ProjectCatalogService {
  private readonly store = inject(ProjectStoreService);
  private readonly value = signal<ProjectCatalog>(EMPTY_PROJECT_CATALOG);

  readonly catalog = this.value.asReadonly();

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.value.set(await this.store.projectCatalogGet());
    } catch {
      return;
    }
  }
}
