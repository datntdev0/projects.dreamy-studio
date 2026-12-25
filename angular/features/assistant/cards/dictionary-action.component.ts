import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { input, output, signal, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { AssistantActionAnswer } from '@services/models/assistant.models';
import { AssistantDictionaryAction } from '@services/models/assistant.models';
import { DictionaryDiffRow, DictionaryFieldChange } from '@services/models/assistant.models';
import { DictEntryType, termId, toNovelError } from '@services/models/novel.models';
import { NovelContextService } from '@services/novel-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { DiffEntry } from '../assistant.cards.models';
import { DICTIONARY_STAT_KEYS, dictionaryFieldKey } from '../assistant.cards.rules';
import { dictionaryTypeKey, rowEntries } from '../assistant.cards.rules';
import { AssistantCardsAction } from './action.component';
import { AssistantCardsDiff } from './diff.component';
import { AssistantCardsSegments } from './segments.component';

const NO_TEXT = '—';

function entryRowId(row: DictionaryDiffRow): string {
  return row.src;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-cards-dictionary-action',
  imports: [Icon, CoreModule, AssistantCardsAction, AssistantCardsDiff, AssistantCardsSegments],
  templateUrl: './dictionary-action.component.html',
  host: { 'data-testid': 'assistant-cards-dictionary-action', class: 'block min-w-0' },
})
export class AssistantCardsDictionaryAction {
  private readonly dictionary = inject(NovelContextService).dictionary;
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);

  readonly action = input.required<AssistantDictionaryAction>();
  readonly answered = output<AssistantActionAnswer>();

  readonly busy = signal(false);
  readonly statKeys = DICTIONARY_STAT_KEYS;
  readonly entries = computed(this.buildEntries.bind(this));
  readonly excluded = computed(this.buildExcluded.bind(this));
  readonly heading = computed(this.buildHeading.bind(this));

  constructor() {
    effect(this.syncDictionary.bind(this));
  }

  canExclude(row: DictionaryDiffRow): boolean {
    return row.op === 'added' && this.action().status === 'pending';
  }

  fieldLabel(change: DictionaryFieldChange): LanguageKey {
    return dictionaryFieldKey(change.field);
  }

  fieldText(change: DictionaryFieldChange, value: string): string {
    if (change.field === 'type') {
      return this.languageService.translate(dictionaryTypeKey(value as DictEntryType));
    }
    return value || NO_TEXT;
  }

  isExcluded(row: DictionaryDiffRow): boolean {
    return this.excluded().has(row.src);
  }

  async toggleExcluded(row: DictionaryDiffRow): Promise<void> {
    this.busy.set(true);
    try {
      await (this.isExcluded(row) ? this.include(row) : this.exclude(row));
    } catch (cause) {
      const { detail } = toNovelError(cause);
      this.toasts.show(this.languageService.translate('common.errorGeneric', { detail }), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  typeKey(row: DictionaryDiffRow): LanguageKey {
    return dictionaryTypeKey(row.type);
  }

  private buildEntries(): DiffEntry<DictionaryDiffRow>[] {
    return rowEntries(this.action().diff.rows, entryRowId);
  }

  private buildExcluded(): Set<string> {
    const terms = this.dictionary.of(this.action().novelId);
    return new Set(terms.filter((term) => term.excluded).map((term) => term.src));
  }

  private buildHeading(): string {
    const { novelTitle, lang } = this.action();
    return `${novelTitle} · ${lang}`;
  }

  private async exclude(row: DictionaryDiffRow): Promise<void> {
    const { incoming, lang, novelId } = this.action();
    const draft = incoming.entries.find((entry) => entry.src === row.src);
    if (draft) {
      await this.dictionary.exclude(novelId, lang, draft);
    }
  }

  private async include(row: DictionaryDiffRow): Promise<void> {
    const { novelId } = this.action();
    const term = this.dictionary.of(novelId).find((item) => item.src === row.src);
    if (term) {
      await this.dictionary.remove(novelId, termId(term));
    }
  }

  private loadDictionary(novelId: number): void {
    void this.dictionary.ensure(novelId);
  }

  private syncDictionary(): void {
    untracked(this.loadDictionary.bind(this, this.action().novelId));
  }
}
