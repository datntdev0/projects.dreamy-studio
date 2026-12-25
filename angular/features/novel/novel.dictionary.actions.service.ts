import { inject, Injectable } from '@angular/core';
import { DictChange, DictDraft, DictTerm, TargetLang } from '@services/models/novel.models';
import { DictTermPatch, DictTranslationPatch, toNovelError } from '@services/models/novel.models';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastAction } from '@shared/toast/toast.models';
import { ToastService } from '@shared/toast/toast.service';

import { NovelDictionaryService } from './novel.dictionary.service';

@Injectable({ providedIn: 'root' })
export class NovelDictionaryActionsService {
  private readonly dictionary = inject(NovelDictionaryService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);

  async add(novelId: number, draft: DictDraft): Promise<boolean> {
    const src = draft.src.trim();
    if (!src) {
      this.warn('novel.dictionary.required');
      return false;
    }
    if (this.dictionary.find(novelId, src)?.excluded === false) {
      this.dictionary.show(novelId, false, src);
      this.warn('novel.error.dictionaryDuplicate');
      return false;
    }
    return this.attempt(this.runAdd.bind(this, novelId, { ...draft, src }));
  }

  exclude(novelId: number, term: DictTerm): Promise<boolean> {
    return this.attempt(this.runExclude.bind(this, novelId, term));
  }

  remove(novelId: number, term: DictTerm): Promise<boolean> {
    return this.attempt(this.runRemove.bind(this, novelId, term));
  }

  restore(novelId: number, term: DictTerm): Promise<boolean> {
    return this.attempt(this.runRestore.bind(this, novelId, term));
  }

  retranslate(novelId: number, term: DictTerm): Promise<boolean> {
    return this.attempt(this.runRetranslate.bind(this, novelId, term));
  }

  translate(
    novelId: number,
    term: DictTerm,
    target: TargetLang,
    patch: DictTranslationPatch,
  ): Promise<boolean> {
    return this.attempt(this.runTranslate.bind(this, novelId, term, target, patch));
  }

  update(novelId: number, term: DictTerm, patch: DictTermPatch): Promise<boolean> {
    if (patch.src === '') {
      this.warn('novel.dictionary.required');
      return Promise.resolve(false);
    }
    return this.attempt(this.runUpdate.bind(this, novelId, term, patch));
  }

  private announce(change: DictChange, plain: LanguageKey, flagged: LanguageKey): void {
    if (change.flagged > 0) {
      this.warn(flagged, { count: change.flagged });
    } else {
      this.toasts.show(this.languageService.translate(plain));
    }
  }

  private async attempt(run: () => Promise<void>): Promise<boolean> {
    try {
      await run();
      return true;
    } catch (cause) {
      this.fail(cause);
      return false;
    }
  }

  private fail(cause: unknown): void {
    const { code, detail } = toNovelError(cause);
    if (code === 'dictionary_duplicate') {
      this.warn('novel.error.dictionaryDuplicate');
      return;
    }
    this.toasts.show(this.languageService.translate('common.errorGeneric', { detail }), 'danger');
  }

  private notify(key: LanguageKey, src: string, undo: () => Promise<void>): void {
    const action: ToastAction = {
      label: this.languageService.translate('novel.dictionary.undo'),
      run: this.undo.bind(this, undo),
    };
    this.toasts.show(this.languageService.translate(key, { src }), 'success', action);
  }

  private async runAdd(novelId: number, draft: DictDraft): Promise<void> {
    const change = await this.dictionary.add(novelId, draft);
    this.dictionary.show(novelId, false, change.entry.src);
    this.announce(change, 'novel.dictionary.added', 'novel.dictionary.addedFlagged');
  }

  private async runExclude(novelId: number, term: DictTerm): Promise<void> {
    await this.dictionary.exclude(novelId, term);
    this.dictionary.select(novelId, null);
    const undo = this.undoExclude.bind(this, novelId, term);
    this.notify('novel.dictionary.excluded.done', term.src, undo);
  }

  private async runRemove(novelId: number, term: DictTerm): Promise<void> {
    await this.dictionary.remove(novelId, term);
    this.dictionary.select(novelId, null);
    this.notify('novel.dictionary.deleted', term.src, this.undoRemove.bind(this, novelId, term));
  }

  private async runRestore(novelId: number, term: DictTerm): Promise<void> {
    await this.dictionary.restore(novelId, term.src);
    this.dictionary.select(novelId, null);
    const undo = this.undoRestore.bind(this, novelId, term);
    this.notify('novel.dictionary.restored', term.src, undo);
  }

  private async runRetranslate(novelId: number, term: DictTerm): Promise<void> {
    await this.dictionary.retranslate(novelId, term);
    this.toasts.show(this.languageService.translate('novel.dictionary.retranslating'));
  }

  private async runTranslate(
    novelId: number,
    term: DictTerm,
    target: TargetLang,
    patch: DictTranslationPatch,
  ): Promise<void> {
    const change = await this.dictionary.translate(novelId, term, target, patch);
    this.announce(change, 'novel.dictionary.saved', 'novel.dictionary.savedFlagged');
  }

  private async runUpdate(novelId: number, term: DictTerm, patch: DictTermPatch): Promise<void> {
    const change = await this.dictionary.update(novelId, term, patch);
    if (this.dictionary.viewOf(novelId).selected === term.src) {
      this.dictionary.select(novelId, change.entry.src);
    }
    this.announce(change, 'novel.dictionary.saved', 'novel.dictionary.savedFlagged');
  }

  private undo(run: () => Promise<void>): void {
    void this.attempt(run);
  }

  private async undoExclude(novelId: number, term: DictTerm): Promise<void> {
    await this.dictionary.restore(novelId, term.src);
    this.dictionary.show(novelId, false, term.src);
  }

  private async undoRemove(novelId: number, term: DictTerm): Promise<void> {
    await this.dictionary.recover(novelId, term);
    this.dictionary.show(novelId, term.excluded, term.src);
  }

  private async undoRestore(novelId: number, term: DictTerm): Promise<void> {
    await this.dictionary.exclude(novelId, term);
    this.dictionary.show(novelId, true, term.src);
  }

  private warn(key: LanguageKey, params: LanguageParams = {}): void {
    this.toasts.show(this.languageService.translate(key, params), 'warning');
  }
}
