import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { AssistantActionAnswer, AssistantActionStatus } from '@services/models/assistant.models';
import { ScriptingDiffStats } from '@services/models/assistant.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { formatStamp } from '@shared/utils/format';

import { ActionStatusView, DiffStatKeys, DiffStatView } from '../assistant.cards.models';
import { ACTION_STATUS_VIEWS, isPending, statViews } from '../assistant.cards.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-cards-action',
  imports: [Button, Icon, CoreModule],
  templateUrl: './action.component.html',
  host: { 'data-testid': 'assistant-cards-action', class: 'block min-w-0' },
})
export class AssistantCardsAction {
  readonly status = input.required<AssistantActionStatus>();
  readonly note = input<string | null>(null);
  readonly createdAt = input.required<string>();
  readonly icon = input.required<string>();
  readonly eyebrow = input.required<LanguageKey>();
  readonly heading = input.required<string>();
  readonly label = input.required<string>();
  readonly summary = input('');
  readonly stats = input.required<ScriptingDiffStats>();
  readonly statKeys = input.required<DiffStatKeys>();
  readonly acceptedKey = input<LanguageKey>(ACTION_STATUS_VIEWS.accepted.key);
  readonly collapsible = input(false);
  readonly expanded = input(false);
  readonly answered = output<AssistantActionAnswer>();
  readonly expandToggled = output();

  readonly opened = signal(false);
  readonly rejecting = signal(false);
  readonly reason = signal('');
  readonly pending = computed(this.buildPending.bind(this));
  readonly collapsed = computed(this.buildCollapsed.bind(this));
  readonly statusView = computed(this.buildStatusView.bind(this));
  readonly statList = computed(this.buildStatList.bind(this));
  readonly proposedAt = computed(this.buildProposedAt.bind(this));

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
    this.reason.set('');
  }

  sendReject(): void {
    if (!this.pending()) {
      return;
    }
    this.answered.emit({ decision: 'reject', note: this.reason().trim() });
    this.cancelReject();
  }

  onReasonInput(event: Event): void {
    this.reason.set((event.target as HTMLTextAreaElement).value);
  }

  toggleOpened(): void {
    this.opened.set(!this.opened());
  }

  private buildPending(): boolean {
    return isPending(this.status());
  }

  private buildCollapsed(): boolean {
    return !this.pending() && !this.opened();
  }

  private buildStatusView(): ActionStatusView {
    const status = this.status();
    const view = ACTION_STATUS_VIEWS[status];
    return status === 'accepted' ? { ...view, key: this.acceptedKey() } : view;
  }

  private buildStatList(): DiffStatView[] {
    return statViews(this.stats(), this.statKeys());
  }

  private buildProposedAt(): string {
    return formatStamp(this.createdAt());
  }
}
