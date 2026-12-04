import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { signal } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { AssistantActionAnswer, AssistantScriptingAction } from '@services/models/assistant.models';
import { ScriptingDiffOp, ScriptingDiffStats } from '@services/models/assistant.models';
import { ScriptingFieldChange } from '@services/models/assistant.models';
import { BlockType, CastMember, pad2 } from '@services/models/scripting.models';
import { SpeakerClass, speakerClass } from '@services/models/scripting.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { formatStamp } from '@shared/utils/format';

import { ActionStatusView, ScriptingDiffEntry } from '../assistant.cards.models';
import { ACTION_STATUS_VIEWS, BLOCK_ICONS, blockTypeKey } from '../assistant.cards.rules';
import { collapseRows, DIFF_MARKS, fieldKey } from '../assistant.cards.rules';
import { isPending, rowEntries } from '../assistant.cards.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-cards-scripting-action',
  imports: [Button, Icon, CoreModule],
  templateUrl: './scripting-action.component.html',
  host: { 'data-testid': 'assistant-cards-scripting-action', class: 'block min-w-0' },
})
export class AssistantCardsScriptingAction {
  readonly action = input.required<AssistantScriptingAction>();
  readonly answered = output<AssistantActionAnswer>();

  readonly expanded = signal(false);
  readonly opened = signal(false);
  readonly rejecting = signal(false);
  readonly note = signal('');
  readonly entries = computed(this.buildEntries.bind(this));
  readonly stats = computed(this.buildStats.bind(this));
  readonly pending = computed(this.buildPending.bind(this));
  readonly collapsed = computed(this.buildCollapsed.bind(this));
  readonly statusView = computed(this.buildStatusView.bind(this));
  readonly unitLabel = computed(this.buildUnitLabel.bind(this));
  readonly proposedAt = computed(this.buildProposedAt.bind(this));
  readonly collapsible = computed(this.buildCollapsible.bind(this));

  private readonly language = inject(LanguageService);

  accept(): void {
    if (this.pending()) {
      this.answered.emit({ decision: 'accept', note: '' });
    }
  }

  startReject(): void {
    if (this.pending()) {
      this.rejecting.set(true);
    }
  }

  cancelReject(): void {
    this.rejecting.set(false);
    this.note.set('');
  }

  sendReject(): void {
    if (!this.pending()) {
      return;
    }
    this.answered.emit({ decision: 'reject', note: this.note().trim() });
    this.cancelReject();
  }

  onNoteInput(event: Event): void {
    this.note.set((event.target as HTMLTextAreaElement).value);
  }

  toggleOpened(): void {
    this.opened.set(!this.opened());
  }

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

  mark(op: ScriptingDiffOp): string {
    return DIFF_MARKS[op];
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

  private buildEntries(): ScriptingDiffEntry[] {
    const rows = this.action().diff.rows;
    return this.expanded() ? rowEntries(rows) : collapseRows(rows);
  }

  private buildStats(): ScriptingDiffStats {
    return this.action().diff.stats;
  }

  private buildPending(): boolean {
    return isPending(this.action().status);
  }

  private buildCollapsed(): boolean {
    return !this.pending() && !this.opened();
  }

  private buildStatusView(): ActionStatusView {
    return ACTION_STATUS_VIEWS[this.action().status];
  }

  private buildUnitLabel(): string {
    const action = this.action();
    const unit = this.language.translate(`scripting.editor.unit.${action.unit}` as LanguageKey);
    return `${unit} ${pad2(action.unitNo)}`;
  }

  private buildProposedAt(): string {
    return formatStamp(this.action().createdAt);
  }

  private buildCollapsible(): boolean {
    return this.expanded() || this.entries().length !== this.action().diff.rows.length;
  }
}
