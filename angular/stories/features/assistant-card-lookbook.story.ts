import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { AssistantCardsLookbookAction } from '@features/assistant/cards/lookbook-action.component';
import { AssistantLookbookAction } from '@services/models/assistant.models';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { AssistantCardStoryHost, CARD_STORY_ARG_TYPES } from './assistant-card.host';
import {
  CHARACTER_LOOKBOOK_ACTION,
  LOCATION_LOOKBOOK_ACTION,
} from './assistant-card-lookbook.mocks';
import { LOOKBOOK_ACTION_STREAM, UNCHANGED_LOOKBOOK_ACTION } from './assistant-card-lookbook.mocks';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-card-lookbook-story',
  imports: [AssistantCardsLookbookAction],
  template: `
    <div
      class="grid content-start gap-md p-lg"
      [style.width.px]="width"
      data-testid="assistant-card-lookbook-story"
    >
      @for (action of current(); track action.id; let index = $index) {
        <app-assistant-cards-lookbook-action [action]="action" (answered)="answer(index, $event)" />
      }
      <span
        class="fs-xs font-mono text-break text-muted"
        data-testid="assistant-card-lookbook-story-log"
      >
        agent ← {{ log() || '—' }}
      </span>
    </div>
  `,
})
class AssistantCardLookbookStory extends AssistantCardStoryHost<AssistantLookbookAction> {
  @Input() actions: AssistantLookbookAction[] = [CHARACTER_LOOKBOOK_ACTION];
}

const meta: Meta<AssistantCardLookbookStory> = {
  title: 'Features/Assistant/Card Lookbook',
  component: AssistantCardLookbookStory,
  parameters: { layout: 'fullscreen' },
  argTypes: CARD_STORY_ARG_TYPES,
};

export default meta;

type Story = StoryObj<AssistantCardLookbookStory>;

export const Character: Story = { args: { actions: [CHARACTER_LOOKBOOK_ACTION] } };

export const Location: Story = { args: { actions: [LOCATION_LOOKBOOK_ACTION] } };

export const Stream: Story = { args: { actions: LOOKBOOK_ACTION_STREAM } };

export const NoChanges: Story = { args: { actions: [UNCHANGED_LOOKBOOK_ACTION] } };
