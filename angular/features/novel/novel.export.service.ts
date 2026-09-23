import { inject, Injectable, signal } from '@angular/core';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { NovelSummary } from './novel.models';
import { displayName, exportFileName, fileNameOf, toNovelError } from './novel.rules';
import { NovelService } from './novel.service';

@Injectable({ providedIn: 'root' })
export class NovelExportService {
  private readonly novels = inject(NovelService);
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
    const path = await this.novels.packageSavePick(exportFileName(novel));
    if (path === null) {
      return;
    }
    const result = await this.novels.packageExport(novel.id, path);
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
