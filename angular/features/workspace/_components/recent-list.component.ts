import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, OnChanges } from '@angular/core';
import { output, signal } from '@angular/core';
import { Badge } from '@components/badge';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { RecentWorkspace } from '@services/models/workspace.models';
import { WorkspaceStoreService } from '@services/workspace-store.service';
import { CoreModule } from '@shared/core.module';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageService } from '@shared/language/language.service';

import { formatLastOpened, formatSize, isAccessible, projectsKey } from '../workspace.rules';
import { reasonKey } from '../workspace.rules';

const SIZE_PENDING = '…';
const SIZE_UNKNOWN = '—';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workspace-recent-list',
  imports: [Badge, Button, Icon, CoreModule, NgTemplateOutlet],
  templateUrl: './recent-list.component.html',
  host: { 'data-testid': 'workspace-recent-list', class: 'contents' },
})
export class WorkspaceRecentList implements OnChanges {
  private readonly store = inject(WorkspaceStoreService);
  private readonly languageService = inject(LanguageService);
  private readonly dialogs = inject(DialogService);
  private readonly requested = new Set<string>();

  readonly rows = input<RecentWorkspace[]>([]);
  readonly lastUsedPath = input<string | null>(null);
  readonly currentOpenable = input(false);
  readonly opened = output<RecentWorkspace>();
  readonly relocated = output<RecentWorkspace>();
  readonly removed = output<void>();

  readonly sizes = signal<Record<string, string>>({});
  readonly reasonKey = reasonKey;
  readonly projectsKey = projectsKey;

  ngOnChanges(): void {
    for (const row of this.rows().filter(isAccessible)) {
      void this.measureRow(row.path);
    }
  }

  formatLastOpened(iso: string): string {
    return formatLastOpened(iso, this.languageService.locale());
  }

  sizeOf(path: string): string {
    return this.sizes()[path] ?? SIZE_PENDING;
  }

  open(row: RecentWorkspace): void {
    this.opened.emit(row);
  }

  openByKey(event: Event, row: RecentWorkspace): void {
    if (event.target === event.currentTarget) {
      event.preventDefault();
      this.open(row);
    }
  }

  relocate(row: RecentWorkspace): void {
    this.relocated.emit(row);
  }

  delete(row: RecentWorkspace): void {
    void this.dialogs.ask({
      title: this.languageService.translate('splash.recent.deleteTitle'),
      message: this.languageService.translate('splash.recent.deleteMessage', {
        name: row.name,
        path: row.path,
      }),
      warning: this.languageService.translate('splash.recent.deleteWarning'),
      confirmLabel: this.languageService.translate('common.delete'),
      confirmIcon: 'trash',
      onConfirm: this.deleteWorkspace.bind(this, row),
    });
  }

  async removeFromList(row: RecentWorkspace): Promise<void> {
    await this.store.recentRemove(row.path);
    this.removed.emit();
  }

  private async deleteWorkspace(row: RecentWorkspace): Promise<void> {
    await this.store.delete(row.path);
    this.removed.emit();
  }

  private async measureRow(path: string): Promise<void> {
    if (this.requested.has(path)) {
      return;
    }
    this.requested.add(path);
    const text = await this.sizeText(path);
    this.sizes.set({ ...this.sizes(), [path]: text });
  }

  private async sizeText(path: string): Promise<string> {
    try {
      return formatSize(await this.store.measure(path));
    } catch {
      return SIZE_UNKNOWN;
    }
  }
}
