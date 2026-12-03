import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { DictProposal, InlineDiff, ProposalDecision } from '../assistant.models';
import { ProposalResolution, ProposalStatus, TranslationFinding } from '../assistant.models';
import { TranslationReview } from '../assistant.models';
import { CATEGORY_KEYS, countResolved, countSeverity, inlineDiff } from '../assistant.proposals';
import { pendingIds, SEVERITY_KEYS, STATUS_KEYS } from '../assistant.proposals';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-review-card',
  imports: [Icon, CoreModule],
  templateUrl: './review-card.component.html',
})
export class AssistantReviewCard {
  readonly review = input.required<TranslationReview>();
  readonly messageId = input.required<string>();
  readonly busy = input(false);
  readonly resolved = output<ProposalResolution>();

  readonly pending = computed(this.buildPending.bind(this));
  readonly errors = computed(this.buildErrors.bind(this));
  readonly warnings = computed(this.buildWarnings.bind(this));
  readonly infos = computed(this.buildInfos.bind(this));
  readonly done = computed(this.buildDone.bind(this));
  readonly total = computed(this.buildTotal.bind(this));

  severityKey(finding: TranslationFinding): LanguageKey {
    return SEVERITY_KEYS[finding.severity];
  }

  categoryKey(finding: TranslationFinding): LanguageKey {
    return CATEGORY_KEYS[finding.category];
  }

  statusKey(status: ProposalStatus): LanguageKey {
    return STATUS_KEYS[status];
  }

  diffOf(finding: TranslationFinding): InlineDiff {
    return inlineDiff(finding);
  }

  decide(ids: string[], status: ProposalDecision): void {
    if (ids.length > 0 && !this.busy()) {
      this.resolved.emit({ messageId: this.messageId(), itemIds: ids, status });
    }
  }

  applyOne(item: TranslationFinding | DictProposal): void {
    this.decide([item.id], 'applied');
  }

  rejectOne(item: TranslationFinding | DictProposal): void {
    this.decide([item.id], 'rejected');
  }

  applyAll(): void {
    this.decide(this.pending(), 'applied');
  }

  rejectAll(): void {
    this.decide(this.pending(), 'rejected');
  }

  private buildPending(): string[] {
    return pendingIds(this.review());
  }

  private buildErrors(): number {
    return countSeverity(this.review().findings, 'error');
  }

  private buildWarnings(): number {
    return countSeverity(this.review().findings, 'warning');
  }

  private buildInfos(): number {
    return countSeverity(this.review().findings, 'info');
  }

  private buildDone(): number {
    return countResolved([...this.review().findings, ...this.review().dictionary]);
  }

  private buildTotal(): number {
    return this.review().findings.length + this.review().dictionary.length;
  }
}
