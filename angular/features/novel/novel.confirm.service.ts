import { inject, Injectable } from '@angular/core';
import { TabsService } from '@layout/tabs.service';
import { displayName, NovelSummary, toNovelError } from '@services/models/novel.models';
import { DialogItem } from '@shared/dialogs/dialog.models';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { formatCount } from '@shared/utils/format';

import { NovelChaptersService } from './novel.chapters.service';
import { NovelDictionaryService } from './novel.dictionary.service';
import { NovelKnowledgeService } from './novel.knowledge.service';
import { ReplaceSpec } from './novel.models';
import { MAX_SEARCH_HITS } from './novel.search.rules';
import { NovelService } from './novel.service';
import { NovelTranslationService } from './novel.translation.service';

interface ClearSpec {
  title: LanguageKey;
  message: LanguageKey;
  warning: LanguageKey;
  confirm: LanguageKey;
  done: LanguageKey;
  run: () => Promise<void>;
}

@Injectable({ providedIn: 'root' })
export class NovelConfirmService {
  private readonly dialogs = inject(DialogService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly tabs = inject(TabsService);
  private readonly novels = inject(NovelService);
  private readonly reader = inject(NovelChaptersService);
  private readonly dictionary = inject(NovelDictionaryService);
  private readonly knowledge = inject(NovelKnowledgeService);
  private readonly translation = inject(NovelTranslationService);

  deleteNovels(ids: number[]): Promise<boolean> {
    const known = this.novels.byId();
    const rows: NovelSummary[] = [];
    for (const id of ids) {
      const novel = known.get(id);
      if (novel) {
        rows.push(novel);
      }
    }
    if (rows.length === 0) {
      return Promise.resolve(false);
    }
    const one = rows.length === 1;
    return this.dialogs.ask({
      title: this.languageService.translate(
        one ? 'novel.list.delete' : 'novel.delete.title.other',
        { count: rows.length },
      ),
      eyebrow: this.languageService.translate('novel.cap'),
      closeLabel: this.languageService.translate('common.closeEsc'),
      items: rows.map(this.toItem.bind(this)),
      warning: this.languageService.translate(
        one ? 'novel.delete.warn.one' : 'novel.delete.warn.other',
      ),
      confirmLabel: this.languageService.translate(
        one ? 'common.delete' : 'novel.delete.title.other',
        { count: rows.length },
      ),
      confirmIcon: 'trash',
      onConfirm: this.removeNovels.bind(this, rows),
    });
  }

  async deleteChapter(novelId: number, chapterId: string): Promise<boolean> {
    const row = this.novels.chaptersOf(novelId).find((entry) => entry.id === chapterId);
    if (!row) {
      return false;
    }
    let passages = 0;
    try {
      passages = await this.novels.paragraphCount(novelId, chapterId);
    } catch {
      passages = 0;
    }
    return this.dialogs.ask({
      title: this.languageService.translate('novel.chapters.delete'),
      eyebrow: this.languageService.translate('novel.cap'),
      closeLabel: this.languageService.translate('common.closeEsc'),
      items: [
        {
          name: this.languageService.translate('novel.reader.jumpOption', {
            n: row.seq,
            title: row.title,
          }),
          meta: this.languageService.translate('novel.chapters.delete.meta', {
            words: formatCount(row.wordCount),
            passages,
          }),
        },
      ],
      warning: this.languageService.translate('novel.chapters.delete.warn'),
      confirmLabel: this.languageService.translate('novel.chapters.delete'),
      confirmIcon: 'trash',
      onConfirm: this.removeChapter.bind(this, novelId, row.id, row.title),
    });
  }

  deleteKnowledge(novelId: number, ids: string[], name: string): Promise<boolean> {
    return this.dialogs.ask({
      title: this.languageService.translate('novel.knowledge.remove.title'),
      eyebrow: this.languageService.translate('novel.explorer.knowledge'),
      message: this.languageService.translate('novel.knowledge.remove.message', { name }),
      warning: this.languageService.translate('novel.knowledge.remove.warning'),
      confirmLabel: this.languageService.translate('common.delete'),
      confirmIcon: 'trash',
      cancelLabel: this.languageService.translate('common.cancel'),
      closeLabel: this.languageService.translate('common.closeEsc'),
      tone: 'danger',
      onConfirm: this.knowledge.remove.bind(this.knowledge, novelId, ids),
    });
  }

  clearDictionary(novelId: number): Promise<boolean> {
    return this.askClear(novelId, {
      title: 'novel.clearDictionary.title',
      message: 'novel.clearDictionary.message',
      warning: 'novel.clearDictionary.warning',
      confirm: 'novel.clearDictionary.title',
      done: 'novel.toast.dictionaryCleared',
      run: this.dictionary.clear.bind(this.dictionary, novelId),
    });
  }

  clearTranslation(novelId: number): Promise<boolean> {
    return this.askClear(novelId, {
      title: 'novel.clearTranslation.title',
      message: 'novel.clearTranslation.message',
      warning: 'novel.clearTranslation.warning',
      confirm: 'novel.clearTranslation.title',
      done: 'novel.toast.translationCleared',
      run: this.translation.clear.bind(this.translation, novelId),
    });
  }

  clearKnowledge(novelId: number): Promise<boolean> {
    return this.askClear(novelId, {
      title: 'novel.clearKnowledge.title',
      message: 'novel.clearKnowledge.message',
      warning: 'novel.clearKnowledge.warning',
      confirm: 'novel.clearKnowledge.title',
      done: 'novel.toast.knowledgeCleared',
      run: this.knowledge.clear.bind(this.knowledge, novelId),
    });
  }

  replaceMatches(spec: ReplaceSpec, items: DialogItem[], limited: boolean): Promise<boolean> {
    return this.dialogs.ask({
      title: this.languageService.translate('novel.search.replace.all'),
      eyebrow: this.languageService.translate('novel.cap'),
      message: this.languageService.translate(
        spec.replacement ? 'novel.search.replace.message' : 'novel.search.replace.messageRemove',
        { query: spec.query, replacement: spec.replacement },
      ),
      items,
      warning: this.languageService.translate('novel.search.replace.warning'),
      note: limited
        ? this.languageService.translate('novel.search.replace.limit', { max: MAX_SEARCH_HITS })
        : undefined,
      confirmLabel: this.languageService.translate('novel.search.replace.all'),
      confirmIcon: 'swap',
      cancelLabel: this.languageService.translate('common.cancel'),
      closeLabel: this.languageService.translate('common.closeEsc'),
      tone: 'danger',
    });
  }

  private askClear(novelId: number, spec: ClearSpec): Promise<boolean> {
    const novel = this.novels.novelById(novelId);
    if (!novel) {
      return Promise.resolve(false);
    }
    const title = displayName(novel);
    return this.dialogs.ask({
      title: this.languageService.translate(spec.title),
      eyebrow: this.languageService.translate('novel.cap'),
      message: this.languageService.translate(spec.message, { title }),
      warning: this.languageService.translate(spec.warning),
      confirmLabel: this.languageService.translate(spec.confirm),
      confirmIcon: 'trash',
      cancelLabel: this.languageService.translate('common.cancel'),
      closeLabel: this.languageService.translate('common.closeEsc'),
      tone: 'danger',
      onConfirm: this.runClear.bind(
        this,
        spec,
        this.languageService.translate(spec.done, { title }),
      ),
    });
  }

  private toItem(novel: NovelSummary): DialogItem {
    const author = novel.author.trim() || this.languageService.translate('novel.author.unknown');
    const chapters = formatCount(novel.chapterCount);
    this.novels.ensureCover(novel);
    return {
      name: displayName(novel),
      meta: this.languageService.translate('novel.delete.meta', { author, chapters }),
      image: this.novels.coverUrl.bind(this.novels, novel),
    };
  }

  private async removeNovels(rows: NovelSummary[]): Promise<void> {
    const ids = rows.map((novel) => novel.id);
    try {
      await this.novels.remove(ids);
      this.tabs.closeNovels(ids);
      this.reader.closeNovels(ids);
    } catch (cause) {
      throw this.failure(cause);
    }
    this.toasts.show(this.deletedMessage(rows));
  }

  private async runClear(spec: ClearSpec, doneMessage: string): Promise<void> {
    try {
      await spec.run();
    } catch (cause) {
      throw this.failure(cause);
    }
    this.toasts.show(doneMessage);
  }

  private async removeChapter(novelId: number, chapterId: string, title: string): Promise<void> {
    try {
      await this.reader.deleteChapter(novelId, chapterId);
    } catch (cause) {
      throw this.failure(cause);
    }
    this.toasts.show(this.languageService.translate('novel.toast.chapterDeleted', { title }));
  }

  private deletedMessage(rows: NovelSummary[]): string {
    if (rows.length === 1) {
      return this.languageService.translate('novel.toast.deleted.one', {
        title: displayName(rows[0]),
      });
    }
    return this.languageService.translate('novel.toast.deleted.other', { count: rows.length });
  }

  private failure(cause: unknown): Error {
    return new Error(
      this.languageService.translate('common.errorGeneric', { detail: toNovelError(cause).detail }),
    );
  }
}
