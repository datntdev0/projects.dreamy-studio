import { computed, inject, Injectable, signal } from '@angular/core';
import { RecentWorkspace } from '@services/models/workspace.models';
import { WorkspaceStoreService } from '@services/workspace-store.service';

@Injectable({ providedIn: 'root' })
export class WorkspaceRecentService {
  private readonly store = inject(WorkspaceStoreService);
  private readonly loaded = signal<RecentWorkspace[] | null>(null);

  readonly rows = computed(() => this.loaded() ?? []);

  async ensureLoaded(): Promise<void> {
    if (this.loaded() === null) {
      await this.refresh();
    }
  }

  async refresh(): Promise<void> {
    this.loaded.set(await this.fetchRows());
  }

  private async fetchRows(): Promise<RecentWorkspace[]> {
    try {
      return await this.store.recentList();
    } catch {
      return [];
    }
  }
}
