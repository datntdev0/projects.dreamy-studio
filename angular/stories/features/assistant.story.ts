import type { Meta } from '@storybook/angular-vite';

import { waitFor } from '../screens/novel-screen.helpers';
import { AssistantPanelStory, AssistantStory, openSession, openStart } from './assistant.host';
import { panel, send } from './assistant.host';

const meta: Meta<AssistantPanelStory> = {
  title: 'Features/Assistant/Panel',
  component: AssistantPanelStory,
  parameters: { layout: 'fullscreen' },
  argTypes: { width: { control: { type: 'range', min: 280, max: 720, step: 20 } } },
};

export default meta;

export const Start: AssistantStory = panel({}, openStart);

export const FirstSession: AssistantStory = panel({ sessions: false }, openStart);

export const ManyNovels: AssistantStory = panel({ novels: 40 }, openStart);

export const Working: AssistantStory = panel({ replyDelayMs: 4000 }, async (root) => {
  await openSession(root, 's-terms');
  await send(root, 'Giữ “Chuông triều” là term riêng.');
  await waitFor(root, '[data-testid="assistant-live-activity"]');
});

export const SendFailed: AssistantStory = panel(
  { failSend: true, replyDelayMs: 200 },
  async (root) => {
    await openSession(root, 's-terms');
    await send(root, 'Giữ “Chuông triều” là term riêng.');
    await waitFor(root, '[data-testid="assistant-chat-error"]');
  },
);

export const ActionCards: AssistantStory = panel({ replyDelayMs: 2400 }, async (root) => {
  await openSession(root, 's-rewrite');
  await waitFor(root, '[data-testid="assistant-cards-scripting-action"]');
});

export const DictionaryCards: AssistantStory = panel({ replyDelayMs: 2400 }, async (root) => {
  await openSession(root, 's-dictionary');
  await waitFor(root, '[data-testid="assistant-cards-dictionary-action"]');
});

export const LookbookCards: AssistantStory = panel({ replyDelayMs: 2400 }, async (root) => {
  await openSession(root, 's-lookbook');
  await waitFor(root, '[data-testid="assistant-cards-lookbook-action"]');
});
