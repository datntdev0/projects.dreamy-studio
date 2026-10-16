import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { AssistantActionAnswer, AssistantStorybookAction } from '@services/models/assistant.models';
import { StorybookDiffRow, StorybookFieldChange } from '@services/models/assistant.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { DiffEntry } from '../assistant.cards.models';
import { collapseRows, rowEntries, STORYBOOK_STAT_KEYS } from '../assistant.cards.rules';
import { storybookFieldKey } from '../assistant.cards.rules';
import { AssistantCardsAction } from './action.component';
import { AssistantCardsDiff } from './diff.component';
import { AssistantCardsSegments } from './segments.component';

function beatRowId(row: StorybookDiffRow): string {
  return `${row.from}-${row.to}`;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-cards-storybook-action',
  imports: [Icon, CoreModule, AssistantCardsAction, AssistantCardsDiff, AssistantCardsSegments],
  templateUrl: './storybook-action.component.html',
  host: { 'data-testid': 'assistant-cards-storybook-action', class: 'block min-w-0' },
})
export class AssistantCardsStorybookAction {
  readonly action = input.required<AssistantStorybookAction>();
  readonly answered = output<AssistantActionAnswer>();

  readonly statKeys = STORYBOOK_STAT_KEYS;
  readonly expanded = signal(false);
  readonly entries = computed(this.buildEntries.bind(this));
  readonly collapsible = computed(this.buildCollapsible.bind(this));

  fieldLabel(change: StorybookFieldChange): LanguageKey {
    return storybookFieldKey(change.field);
  }

  toggle(): void {
    this.expanded.set(!this.expanded());
  }

  private buildCollapsible(): boolean {
    return this.expanded() || this.entries().length !== this.action().diff.rows.length;
  }

  private buildEntries(): DiffEntry<StorybookDiffRow>[] {
    const rows = this.action().diff.rows;
    return this.expanded() ? rowEntries(rows, beatRowId) : collapseRows(rows, beatRowId);
  }
}
