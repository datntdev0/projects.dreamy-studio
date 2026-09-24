import { inject, Injectable, signal } from '@angular/core';
import { displayName, NovelSummary, toNovelError } from '@services/models/novel.models';
import { NovelStoreService } from '@services/novel-store.service';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { exportFileName, fileNameOf } from './novel.rules';

@Injectable({ providedIn: 'root' })
export class NovelExportService {
  private readonly store = inject(NovelStoreService);
  private readonly toasts = inject(ToastService);
  private readonly languageService = inject(LanguageService);

  readonly exporting = signal(false);

  canExport(novel: NovelSummary): boolean {
    return !this.exporting() && novel.chapterCount > 0;
  }

  async exportNovel(novel: NovelSummary): Promise<void> {
    if (!this.canExport(novel)) {
      return;
    }
    this.exporting.set(true);
    try {
      await this.saveExport(novel);
    } catch (cause) {
      this.fail(cause);
    } finally {
      this.exporting.set(false);
    }
  }

  private async saveExport(novel: NovelSummary): Promise<void> {
    const path = await this.store.packageSavePick(exportFileName(novel));
    if (path === null) {
      return;
    }
    const result = await this.store.packageExport(novel.id, path);
    const file = fileNameOf(result.path);
    this.toasts.show(
      this.languageService.translate('novel.toast.exported', { title: displayName(novel), file }),
    );
  }

  private fail(cause: unknown): void {
    const detail = toNovelError(cause).detail;
    this.toasts.show(this.languageService.translate('novel.error.generic', { detail }), 'danger');
  }
}
