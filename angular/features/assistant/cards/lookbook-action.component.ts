import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { AssistantActionAnswer, AssistantLookbookAction } from '@services/models/assistant.models';
import { LookbookDiffRow } from '@services/models/assistant.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { DiffEntry } from '../assistant.cards.models';
import { collapseRows, LOOKBOOK_KIND_ICONS, LOOKBOOK_STAT_KEYS } from '../assistant.cards.rules';
import { lookbookKindKey, lookbookVariantKey, rowEntries } from '../assistant.cards.rules';
import { AssistantCardsAction } from './action.component';
import { AssistantCardsDiff } from './diff.component';
import { AssistantCardsSegments } from './segments.component';

function lookbookRowId(row: LookbookDiffRow): string {
  return `${row.target}-${row.id}`;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-cards-lookbook-action',
  imports: [Icon, CoreModule, AssistantCardsAction, AssistantCardsDiff, AssistantCardsSegments],
  templateUrl: './lookbook-action.component.html',
  host: { 'data-testid': 'assistant-cards-lookbook-action', class: 'block min-w-0' },
})
export class AssistantCardsLookbookAction {
  readonly action = input.required<AssistantLookbookAction>();
  readonly answered = output<AssistantActionAnswer>();

  readonly statKeys = LOOKBOOK_STAT_KEYS;
  readonly expanded = signal(false);
  readonly entries = computed(this.buildEntries.bind(this));
  readonly kindIcon = computed(this.buildKindIcon.bind(this));
  readonly kindLabel = computed(this.buildKindLabel.bind(this));
  readonly variantLabel = computed(this.buildVariantLabel.bind(this));
  readonly collapsible = computed(this.buildCollapsible.bind(this));
  readonly created = computed(this.buildCreated.bind(this));

  private readonly language = inject(LanguageService);

  toggle(): void {
    this.expanded.set(!this.expanded());
  }

  private buildEntries(): DiffEntry<LookbookDiffRow>[] {
    const rows = this.action().diff.rows;
    return this.expanded() ? rowEntries(rows, lookbookRowId) : collapseRows(rows, lookbookRowId);
  }

  private buildKindIcon(): string {
    return LOOKBOOK_KIND_ICONS[this.action().entryKind] ?? 'image';
  }

  private buildKindLabel(): string {
    return this.language.translate(lookbookKindKey(this.action().entryKind));
  }

  private buildVariantLabel(): string {
    return this.language.translate(lookbookVariantKey(this.action().entryKind));
  }

  private buildCreated(): boolean {
    return this.action().incoming.entry != null;
  }

  private buildCollapsible(): boolean {
    return this.expanded() || this.entries().length !== this.action().diff.rows.length;
  }
}
