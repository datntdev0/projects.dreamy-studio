import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { AssistantActionAnswer, AssistantScriptingAction } from '@services/models/assistant.models';
import { ScriptingDiffRow, ScriptingFieldChange } from '@services/models/assistant.models';
import { BlockType, CastMember, pad2 } from '@services/models/scripting.models';
import { SpeakerClass, speakerClass } from '@services/models/scripting.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { DiffEntry } from '../assistant.cards.models';
import { BLOCK_ICONS, blockTypeKey, collapseRows, fieldKey } from '../assistant.cards.rules';
import { rowEntries, SCRIPTING_STAT_KEYS } from '../assistant.cards.rules';
import { AssistantCardsAction } from './action.component';
import { AssistantCardsDiff } from './diff.component';
import { AssistantCardsSegments } from './segments.component';

function blockRowId(row: ScriptingDiffRow): string {
  return row.block.id;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-cards-scripting-action',
  imports: [Icon, CoreModule, AssistantCardsAction, AssistantCardsDiff, AssistantCardsSegments],
  templateUrl: './scripting-action.component.html',
  host: { 'data-testid': 'assistant-cards-scripting-action', class: 'block min-w-0' },
})
export class AssistantCardsScriptingAction {
  readonly action = input.required<AssistantScriptingAction>();
  readonly answered = output<AssistantActionAnswer>();

  readonly statKeys = SCRIPTING_STAT_KEYS;
  readonly expanded = signal(false);
  readonly entries = computed(this.buildEntries.bind(this));
  readonly unitLabel = computed(this.buildUnitLabel.bind(this));
  readonly collapsible = computed(this.buildCollapsible.bind(this));

  private readonly language = inject(LanguageService);

  toggle(): void {
    this.expanded.set(!this.expanded());
  }

  icon(type: BlockType): string {
    return BLOCK_ICONS[type] ?? 'list';
  }

  typeKey(type: BlockType | string): LanguageKey {
    return blockTypeKey(type);
  }

  fieldLabel(change: ScriptingFieldChange): LanguageKey {
    return fieldKey(change.field);
  }

  speaker(id: string): string {
    const member = this.member(id);
    if (!member) {
      return id || this.language.translate('scripting.editor.block.who.none');
    }
    return member.kind === 'narrator'
      ? this.language.translate('scripting.editor.narrator')
      : member.name;
  }

  speakerTone(id: string): SpeakerClass {
    return speakerClass(this.member(id));
  }

  fieldValue(change: ScriptingFieldChange, value: string): string {
    if (!value) {
      return this.language.translate('assistant.card.empty');
    }
    if (change.field === 'who') {
      return this.speaker(value);
    }
    return change.field === 'type' ? this.language.translate(blockTypeKey(value)) : value;
  }

  private member(id: string): CastMember | undefined {
    return this.action().cast.find((item) => item.id === id);
  }

  private buildEntries(): DiffEntry<ScriptingDiffRow>[] {
    const rows = this.action().diff.rows;
    return this.expanded() ? rowEntries(rows, blockRowId) : collapseRows(rows, blockRowId);
  }

  private buildUnitLabel(): string {
    const action = this.action();
    const unit = this.language.translate(`scripting.editor.unit.${action.unit}` as LanguageKey);
    return `${unit} ${pad2(action.unitNo)}`;
  }

  private buildCollapsible(): boolean {
    return this.expanded() || this.entries().length !== this.action().diff.rows.length;
  }
}
