import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit } from '@angular/core';
import { Badge } from '@components/badge';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { AppInfo, RecentWorkspace } from '@services/models/workspace.models';
import { WorkspaceStoreService } from '@services/workspace-store.service';
import { CoreModule } from '@shared/core.module';

import { WorkspaceRecentList } from '../_components/recent-list.component';
import { WorkspaceRecentService } from '../workspace.recent.service';
import { firstAccessiblePath } from '../workspace.rules';
import { WorkspaceService } from '../workspace.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workspace-open-panel',
  imports: [Badge, Button, Icon, CoreModule, WorkspaceRecentList],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'workspace-open-panel', class: 'contents' },
})
export class WorkspaceOpenPanel implements OnInit {
  private readonly workspace = inject(WorkspaceService);
  private readonly store = inject(WorkspaceStoreService);
  private readonly recentWorkspaces = inject(WorkspaceRecentService);

  readonly info = input<AppInfo | null>(null);
  readonly recent = this.recentWorkspaces.rows;
  readonly notice = this.workspace.notice;
  readonly lastUsedPath = computed(this.buildLastUsedPath.bind(this));

  ngOnInit(): void {
    void this.recentWorkspaces.ensureLoaded();
  }

  async openWorkspace(): Promise<void> {
    const path = await this.store.folderPick();
    if (path) {
      await this.workspace.start({ path });
    }
  }

  openRecent(row: RecentWorkspace): void {
    void this.workspace.start({ path: row.path });
  }

  async relocate(row: RecentWorkspace): Promise<void> {
    const path = await this.store.folderPick();
    if (path) {
      await this.workspace.start({ path, relocateFrom: row.path });
    }
  }

  refresh(): Promise<void> {
    return this.recentWorkspaces.refresh();
  }

  private buildLastUsedPath(): string | null {
    return firstAccessiblePath(this.recent());
  }
}
