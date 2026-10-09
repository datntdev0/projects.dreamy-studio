import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { AssistantCardsScriptingAction } from '@features/assistant/cards/scripting-action.component';
import { AssistantScriptingAction } from '@services/models/assistant.models';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { AssistantCardStoryHost, CARD_STORY_ARG_TYPES } from './assistant-card.host';
import { ACTION_STREAM, CHAPTER_ACTION, EPISODE_ACTION } from './assistant-card.mocks';
import { UNCHANGED_ACTION } from './assistant-card.mocks';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-card-scripting-story',
  imports: [AssistantCardsScriptingAction],
  template: `
    <div
      class="grid content-start gap-md p-lg"
      [style.width.px]="width"
      data-testid="assistant-card-scripting-story"
    >
      @for (action of current(); track action.id; let index = $index) {
        <app-assistant-cards-scripting-action
          [action]="action"
          (answered)="answer(index, $event)"
        />
      }
      <span
        class="fs-xs font-mono text-break text-muted"
        data-testid="assistant-card-scripting-story-log"
      >
        agent ← {{ log() || '—' }}
      </span>
    </div>
  `,
})
class AssistantCardScriptingStory extends AssistantCardStoryHost<AssistantScriptingAction> {
  @Input() actions: AssistantScriptingAction[] = [EPISODE_ACTION];
}

const meta: Meta<AssistantCardScriptingStory> = {
  title: 'Features/Assistant/Card Scripting',
  component: AssistantCardScriptingStory,
  parameters: { layout: 'fullscreen' },
  argTypes: CARD_STORY_ARG_TYPES,
};

export default meta;

type Story = StoryObj<AssistantCardScriptingStory>;

export const Episode: Story = { args: { actions: [EPISODE_ACTION] } };

export const Chapter: Story = { args: { actions: [CHAPTER_ACTION] } };

export const Stream: Story = { args: { actions: ACTION_STREAM } };

export const NoChanges: Story = { args: { actions: [UNCHANGED_ACTION] } };
