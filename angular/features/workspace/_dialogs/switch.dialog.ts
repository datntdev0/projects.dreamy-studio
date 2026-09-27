import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { RecentWorkspace } from '@services/models/workspace.models';
import { WorkspaceStoreService } from '@services/workspace-store.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { WorkspaceRecentList } from '../_components/recent-list.component';
import { WorkspaceDialogsService } from '../workspace.dialogs.service';
import { LoadRequest } from '../workspace.models';
import { WorkspaceService } from '../workspace.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workspace-switch-dialog',
  imports: [Button, Icon, CoreModule, WorkspaceRecentList],
  templateUrl: './switch.dialog.html',
  host: { 'data-testid': 'workspace-switch-dialog', class: 'contents' },
})
export class WorkspaceSwitchDialog {
  private readonly workspace = inject(WorkspaceService);
  private readonly store = inject(WorkspaceStoreService);
  private readonly switcher = inject(WorkspaceDialogsService);
  private readonly languageService = inject(LanguageService);

  readonly open = this.switcher.switchDialogOpen;
  readonly rows = signal<RecentWorkspace[]>([]);
  readonly notice = signal<string | null>(null);

  constructor() {
    effect(this.syncOpen.bind(this));
  }

  close(): void {
    this.switcher.closeSwitchDialog();
  }

  openRecent(row: RecentWorkspace): void {
    void this.workspace.switchTo({ path: row.path });
  }

  async openFolder(): Promise<void> {
    const path = await this.store.folderPick();
    if (path) {
      await this.switchToPicked({ path });
    }
  }

  async relocate(row: RecentWorkspace): Promise<void> {
    const path = await this.store.folderPick();
    if (path) {
      await this.switchToPicked({ path, relocateFrom: row.path });
    }
  }

  private syncOpen(): void {
    if (this.open()) {
      this.notice.set(null);
      void this.refresh();
    }
  }

  private async switchToPicked(request: LoadRequest): Promise<void> {
    if (await this.workspace.isOpenPath(request.path)) {
      this.notice.set(this.languageService.translate('switch.alreadyOpen'));
      return;
    }
    this.notice.set(null);
    await this.workspace.switchTo(request);
  }

  private async fetchRecent(): Promise<RecentWorkspace[]> {
    try {
      return await this.store.recentList();
    } catch {
      return [];
    }
  }

  private async refresh(): Promise<void> {
    this.rows.set(await this.fetchRecent());
  }
}
