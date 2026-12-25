import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { output } from '@angular/core';
import { Icon } from '@components/icon';
import { AssistantActionAnswer } from '@services/models/assistant.models';
import { AssistantDictionaryAction } from '@services/models/assistant.models';
import { DictionaryDiffRow, DictionaryFieldChange } from '@services/models/assistant.models';
import { DictEntryType } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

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
  private readonly languageService = inject(LanguageService);

  readonly action = input.required<AssistantDictionaryAction>();
  readonly answered = output<AssistantActionAnswer>();

  readonly statKeys = DICTIONARY_STAT_KEYS;
  readonly entries = computed(this.buildEntries.bind(this));
  readonly heading = computed(this.buildHeading.bind(this));

  fieldLabel(change: DictionaryFieldChange): LanguageKey {
    return dictionaryFieldKey(change.field);
  }

  fieldText(change: DictionaryFieldChange, value: string): string {
    if (change.field === 'type') {
      return this.languageService.translate(dictionaryTypeKey(value as DictEntryType));
    }
    return value || NO_TEXT;
  }

  typeKey(row: DictionaryDiffRow): LanguageKey {
    return dictionaryTypeKey(row.type);
  }

  private buildEntries(): DiffEntry<DictionaryDiffRow>[] {
    return rowEntries(this.action().diff.rows, entryRowId);
  }

  private buildHeading(): string {
    const { novelTitle, lang } = this.action();
    return `${novelTitle} · ${lang}`;
  }
}
