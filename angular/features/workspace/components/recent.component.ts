import { ChangeDetectionStrategy, Component, inject, input, OnChanges } from '@angular/core';
import { output, signal } from '@angular/core';
import { Badge } from '@components/badge';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { RecentWorkspace, RecentWorkspaceReason } from '@services/models/workspace.models';
import { WorkspaceStoreService } from '@services/workspace-store.service';
import { CoreModule } from '@shared/core.module';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const KILO = 1024;

const SIZE_PENDING = '…';
const SIZE_UNKNOWN = '—';

const REASON_KEYS: Record<RecentWorkspaceReason, LanguageKey> = {
  missing: 'splash.reason.missing',
  not_a_directory: 'splash.reason.not_a_directory',
  no_access: 'splash.reason.no_access',
};

function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= KILO && unit < SIZE_UNITS.length - 1) {
    value /= KILO;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${SIZE_UNITS[unit]}`;
}

function formatLastOpened(iso: string, locale: string): string {
  const date = new Date(iso);
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  return Number.isNaN(date.getTime()) ? iso : format.format(date);
}

function reasonKey(reason: RecentWorkspaceReason | undefined): LanguageKey {
  return REASON_KEYS[reason ?? 'missing'];
}

function projectsKey(count: number): LanguageKey {
  return count === 1 ? 'splash.recent.projects.one' : 'splash.recent.projects.other';
}

function isMeasurable(row: RecentWorkspace): boolean {
  return row.status === 'ok';
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-recent-workspace-list',
  imports: [Badge, Button, Icon, CoreModule],
  templateUrl: './recent.component.html',
  host: { 'data-testid': 'recent-workspace-list' },
})
export class RecentWorkspaceList implements OnChanges {
  private readonly store = inject(WorkspaceStoreService);
  private readonly languageService = inject(LanguageService);
  private readonly dialogs = inject(DialogService);
  private readonly requested = new Set<string>();

  readonly rows = input<RecentWorkspace[]>([]);
  readonly lastUsedPath = input<string | null>(null);
  readonly currentOpenable = input(false);
  readonly opened = output<RecentWorkspace>();
  readonly relocated = output<RecentWorkspace>();
  readonly deleted = output<void>();

  readonly sizes = signal<Record<string, string>>({});
  readonly reasonKey = reasonKey;
  readonly projectsKey = projectsKey;

  ngOnChanges(): void {
    for (const row of this.rows().filter(isMeasurable)) {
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
      confirmLabel: this.languageService.translate('splash.recent.delete'),
      confirmIcon: 'trash',
      onConfirm: this.removeWorkspace.bind(this, row),
    });
  }

  private async removeWorkspace(row: RecentWorkspace): Promise<void> {
    await this.store.delete(row.path);
    this.deleted.emit();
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
