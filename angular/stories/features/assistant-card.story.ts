import { ChangeDetectionStrategy, Component, Input, OnChanges, signal } from '@angular/core';
import { AssistantCardsScriptingAction } from '@features/assistant/cards/scripting-action.component';
import { AssistantActionAnswer } from '@services/models/assistant.models';
import { AssistantScriptingAction } from '@services/models/assistant.models';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { ACTION_STREAM, CHAPTER_ACTION, EPISODE_ACTION } from './assistant-card.mocks';
import { UNCHANGED_ACTION, withStatus } from './assistant-card.mocks';

const CARD_WIDTH = 480;

function answerText(answer: AssistantActionAnswer): string {
  return answer.note ? `${answer.decision}: ${answer.note}` : answer.decision;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-card-story',
  imports: [AssistantCardsScriptingAction],
  template: `
    <div
      class="grid content-start gap-md p-lg"
      [style.width.px]="width"
      data-testid="assistant-card-story"
    >
      @for (action of current(); track action.id; let index = $index) {
        <app-assistant-cards-scripting-action
          [action]="action"
          (answered)="answer(index, $event)"
        />
      }
      <span class="fs-xs font-mono text-break text-muted" data-testid="assistant-card-story-log">
        agent ← {{ log() || '—' }}
      </span>
    </div>
  `,
})
class AssistantCardStory implements OnChanges {
  @Input() actions: AssistantScriptingAction[] = [EPISODE_ACTION];
  @Input() width = CARD_WIDTH;

  readonly current = signal<AssistantScriptingAction[]>([]);
  readonly log = signal('');

  ngOnChanges(): void {
    this.current.set(this.actions);
    this.log.set('');
  }

  answer(index: number, answer: AssistantActionAnswer): void {
    const status = answer.decision === 'accept' ? 'accepted' : 'rejected';
    this.update(index, status, { note: answer.note || null });
    this.log.set(answerText(answer));
  }

  private update(
    index: number,
    status: AssistantScriptingAction['status'],
    extra: Partial<AssistantScriptingAction> = {},
  ): void {
    const next = [...this.current()];
    next[index] = withStatus(next[index], status, extra);
    this.current.set(next);
  }
}

const meta: Meta<AssistantCardStory> = {
  title: 'Features/Assistant/Cards',
  component: AssistantCardStory,
  parameters: { layout: 'fullscreen' },
  argTypes: {
    width: { control: { type: 'range', min: 280, max: 720, step: 20 } },
  },
};

export default meta;

type Story = StoryObj<AssistantCardStory>;

export const Episode: Story = { args: { actions: [EPISODE_ACTION] } };

export const Chapter: Story = { args: { actions: [CHAPTER_ACTION] } };

export const Stream: Story = { args: { actions: ACTION_STREAM } };

export const NoChanges: Story = { args: { actions: [UNCHANGED_ACTION] } };
