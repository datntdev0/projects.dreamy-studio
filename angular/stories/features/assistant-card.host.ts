import { Directive, Input, OnChanges, signal } from '@angular/core';
import { AssistantAction, AssistantActionAnswer } from '@services/models/assistant.models';

import { withStatus } from './assistant-card.mocks';

export const CARD_WIDTH = 480;

export const CARD_STORY_ARG_TYPES = {
  width: { control: { type: 'range', min: 280, max: 720, step: 20 } },
} as const;

function answerText(answer: AssistantActionAnswer): string {
  return answer.note ? `${answer.decision}: ${answer.note}` : answer.decision;
}

@Directive()
export abstract class AssistantCardStoryHost<T extends AssistantAction> implements OnChanges {
  @Input() width = CARD_WIDTH;

  abstract actions: T[];

  readonly current = signal<T[]>([]);
  readonly log = signal('');

  ngOnChanges(): void {
    this.current.set(this.actions);
    this.log.set('');
  }

  answer(index: number, answer: AssistantActionAnswer): void {
    const status = answer.decision === 'accept' ? 'accepted' : 'rejected';
    const next = [...this.current()];
    next[index] = withStatus(next[index], status, { note: answer.note || null } as Partial<T>);
    this.current.set(next);
    this.log.set(answerText(answer));
  }
}
