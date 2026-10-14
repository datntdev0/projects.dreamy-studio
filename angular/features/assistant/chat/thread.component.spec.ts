import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LookbookContextService } from '@services/lookbook-context.service';
import { projectScope } from '@services/models/assistant.models';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AssistantWorld,
  botMessage,
  createAssistantWorld,
  lookbookAction,
  scriptingAction,
  sessionRow,
  stubTauriOpener,
  userMessage,
} from '../../../testing/assistant-fixtures';
import { deferred } from '../../../testing/deferred';
import { all, eventually, find, flush, text } from '../../../testing/dom';
import { LOOKBOOK_PROJECT_ID } from '../../../testing/lookbook-fixtures';
import { enterWorkspace } from '../../../testing/novel-fixtures';
import { AUDIOBOOK_PROJECT_ID } from '../../../testing/scripting-fixtures';
import { AssistantChatInspectorPanel } from './inspector.panel';

type CardKind = 'scripting' | 'lookbook';

const SCRIPT_ACTION = 'a-script';

const LOOK_ACTION = 'a-look';

const SESSION_ID = 's-cards';

function proposals() {
  return [scriptingAction(SCRIPT_ACTION), lookbookAction(LOOK_ACTION)];
}

function cardSession(actions = proposals()) {
  return sessionRow(SESSION_ID, {
    title: 'Edit chapter one',
    scope: projectScope(AUDIOBOOK_PROJECT_ID),
    messages: [
      userMessage('m1', 'Please tighten chapter one'),
      botMessage('m2', 'I **proposed** two edits, see [docs](https://example.com/docs).', {
        activities: ['diff_project_scripting(project 1)', 'diff_project_lookbook(project 6)'],
        actions,
      }),
      userMessage('m3', '<action-answer decision="reject">older note</action-answer>', {
        actionId: 'a-old',
      }),
    ],
  });
}

async function mount(
  world: AssistantWorld,
): Promise<ComponentFixture<AssistantChatInspectorPanel>> {
  await enterWorkspace();
  const panel = TestBed.createComponent(AssistantChatInspectorPanel);
  await flush(panel);
  await eventually(panel, () => expect(find(panel, 'assistant-recent-item')).not.toBeNull());
  await openFirstRecent(panel);
  expect(world.ipc.called('assistant_session_get')).toBe(1);
  return panel;
}

async function openFirstRecent(panel: ComponentFixture<AssistantChatInspectorPanel>) {
  (find(panel, 'assistant-recent-item') as HTMLElement).click();
  await flush(panel);
  await eventually(panel, () => expect(find(panel, 'assistant-message-assistant')).not.toBeNull());
}

function cardOf(panel: ComponentFixture<AssistantChatInspectorPanel>, kind: CardKind): HTMLElement {
  const card = find(panel, `assistant-cards-${kind}-action`);
  if (!card) {
    throw new Error(`no ${kind} card`);
  }
  return card;
}

async function pressCard(
  panel: ComponentFixture<AssistantChatInspectorPanel>,
  kind: CardKind,
  testId: string,
): Promise<void> {
  const host = cardOf(panel, kind).querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (!host) {
    throw new Error(`nothing to press for ${testId} in the ${kind} card`);
  }
  (host.matches('button') ? host : (host.querySelector('button') ?? host)).click();
  await flush(panel);
}

function statusOf(
  panel: ComponentFixture<AssistantChatInspectorPanel>,
  kind: CardKind,
): string | undefined {
  const card = cardOf(panel, kind).querySelector<HTMLElement>(
    '[data-testid="assistant-cards-action-card"]',
  );
  return card?.dataset['status'];
}

function statusText(panel: ComponentFixture<AssistantChatInspectorPanel>, kind: CardKind): string {
  const status = cardOf(panel, kind).querySelector('[data-testid="assistant-cards-action-status"]');
  return (status?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

async function writeReason(
  panel: ComponentFixture<AssistantChatInspectorPanel>,
  kind: CardKind,
  reason: string,
): Promise<void> {
  const field = cardOf(panel, kind).querySelector<HTMLTextAreaElement>(
    '[data-testid="assistant-cards-action-reason"]',
  );
  if (!field) {
    throw new Error('the rejection form is closed');
  }
  field.value = reason;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await flush(panel);
}

async function rejectWith(
  panel: ComponentFixture<AssistantChatInspectorPanel>,
  kind: CardKind,
  reason: string,
): Promise<void> {
  await pressCard(panel, kind, 'assistant-cards-action-reject');
  await writeReason(panel, kind, reason);
  await pressCard(panel, kind, 'assistant-cards-action-reject-send');
}

function liveLabels(panel: ComponentFixture<AssistantChatInspectorPanel>): string[] {
  return all(panel, 'assistant-live-activity').map((item) => item.textContent?.trim() ?? '');
}

async function loadContexts(panel: ComponentFixture<AssistantChatInspectorPanel>) {
  await TestBed.inject(ScriptingContextService).ensureLoaded(AUDIOBOOK_PROJECT_ID);
  await TestBed.inject(LookbookContextService).load(LOOKBOOK_PROJECT_ID);
  await flush(panel);
}

describe('AssistantChatInspectorPanel conversation', () => {
  afterEach(() => vi.unstubAllGlobals());

  describe('messages', () => {
    it('renders the visible messages with markdown and tool calls', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      const panel = await mount(world);

      expect(all(panel, 'assistant-message-user')).toHaveLength(1);
      expect(text(panel, 'assistant-message-bubble')).toBe('Please tighten chapter one');
      const reply = find(panel, 'assistant-message-text');
      expect(reply?.querySelector('strong')?.textContent).toBe('proposed');
      expect(text(panel, 'assistant-message-activities-summary')).toContain(
        world.language.translate('assistant.chat.activities', { count: 2 }),
      );
      expect(
        all(panel, 'assistant-message-activity').map((item) => item.textContent?.trim()),
      ).toEqual(['diff_project_scripting(project 1)', 'diff_project_lookbook(project 6)']);
    });

    it('hides the user messages that only carry a card answer', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      const panel = await mount(world);

      const bubbles = all(panel, 'assistant-message-bubble').map((item) => item.textContent);

      expect(bubbles.join(' ')).not.toContain('older note');
    });

    it('opens http links through the system and ignores other links', async () => {
      const world = createAssistantWorld({
        sessions: [
          sessionRow(SESSION_ID, {
            messages: [
              userMessage('m1', 'links'),
              botMessage('m2', '[docs](https://example.com/docs) and [jump](#section)'),
            ],
          }),
        ],
      });
      const opener = stubTauriOpener();
      const panel = await mount(world);
      const anchors = Array.from(
        find(panel, 'assistant-message-text')?.querySelectorAll('a') ?? [],
      );

      const web = new MouseEvent('click', { bubbles: true, cancelable: true });
      anchors[0].dispatchEvent(web);
      const local = new MouseEvent('click', { bubbles: true, cancelable: true });
      anchors[1].dispatchEvent(local);

      expect(web.defaultPrevented).toBe(true);
      expect(local.defaultPrevented).toBe(true);
      expect(opener).toHaveBeenCalledTimes(1);
      expect(opener.mock.calls[0]).toEqual([
        'plugin:opener|open_url',
        { url: 'https://example.com/docs', with: undefined },
        undefined,
      ]);
    });

    it('shows a loading state until the chat has been fetched', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      await enterWorkspace();
      const panel = TestBed.createComponent(AssistantChatInspectorPanel);
      await flush(panel);
      await eventually(panel, () => expect(find(panel, 'assistant-recent-item')).not.toBeNull());
      const gate = deferred<void>();
      world.ipc.on('assistant_session_get', async () => {
        await gate.promise;
        return world.assistant.session(SESSION_ID);
      });

      (find(panel, 'assistant-recent-item') as HTMLElement).click();
      await flush(panel);

      expect(find(panel, 'assistant-chat-loading')).not.toBeNull();
      gate.resolve();
      await eventually(panel, () => expect(find(panel, 'assistant-chat-loading')).toBeNull());
      expect(find(panel, 'assistant-message-assistant')).not.toBeNull();
    });
  });

  describe('accepting a proposal', () => {
    it('applies a script edit and reloads the script', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      const panel = await mount(world);
      await loadContexts(panel);
      const reads = world.ipc.called('preproduction_scripting_get');

      await pressCard(panel, 'scripting', 'assistant-cards-action-accept');

      expect(statusOf(panel, 'scripting')).toBe('accepted');
      expect(world.ipc.lastArgs('assistant_action_accept')).toEqual({
        sessionId: SESSION_ID,
        actionId: SCRIPT_ACTION,
      });
      await eventually(panel, () =>
        expect(world.ipc.called('preproduction_scripting_get')).toBeGreaterThan(reads),
      );
      expect(statusOf(panel, 'lookbook')).toBe('pending');
    });

    it('applies a lookbook edit and reloads the lookbook', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      const panel = await mount(world);
      await loadContexts(panel);
      const reads = world.ipc.called('lookbook_get');

      await pressCard(panel, 'lookbook', 'assistant-cards-action-accept');

      expect(statusOf(panel, 'lookbook')).toBe('accepted');
      expect(world.ipc.lastArgs('assistant_action_accept')).toEqual({
        sessionId: SESSION_ID,
        actionId: LOOK_ACTION,
      });
      await eventually(panel, () =>
        expect(world.ipc.called('lookbook_get')).toBeGreaterThan(reads),
      );
      expect(statusText(panel, 'lookbook')).toBe(
        world.language.translate('assistant.card.lookbook.accepted'),
      );
    });

    it('puts the card back and shows the error when applying fails', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      world.assistant.acceptFailure = 'script changed meanwhile';
      const panel = await mount(world);

      await pressCard(panel, 'scripting', 'assistant-cards-action-accept');

      await eventually(panel, () =>
        expect(text(panel, 'assistant-chat-error')).toContain(
          world.language.translate('assistant.error.send', { detail: 'script changed meanwhile' }),
        ),
      );
      expect(statusOf(panel, 'scripting')).toBe('pending');
      expect(statusText(panel, 'scripting')).toBe(
        world.language.translate('assistant.card.status.pending'),
      );
    });

    it('does not reload anything when the proposal is not accepted', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      world.assistant.acceptFailure = 'nope';
      const panel = await mount(world);
      await loadContexts(panel);
      const reads = world.ipc.called('preproduction_scripting_get');

      await pressCard(panel, 'scripting', 'assistant-cards-action-accept');
      await eventually(panel, () => expect(find(panel, 'assistant-chat-error')).not.toBeNull());

      expect(world.ipc.called('preproduction_scripting_get')).toBe(reads);
    });
  });

  describe('before the assistant confirms a decision', () => {
    it('marks an accepted proposal as applied right away', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      const hold = deferred<void>();
      world.assistant.decisionHold = hold;
      const panel = await mount(world);

      await pressCard(panel, 'scripting', 'assistant-cards-action-accept');

      expect(statusOf(panel, 'scripting')).toBe('accepted');
      expect(statusOf(panel, 'lookbook')).toBe('pending');
      hold.resolve();
      await eventually(panel, () => expect(statusOf(panel, 'scripting')).toBe('accepted'));
    });

    it('marks a rejected proposal with its reason right away', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      const hold = deferred<void>();
      world.assistant.decisionHold = hold;
      const panel = await mount(world);

      await rejectWith(panel, 'lookbook', 'wrong cloak colour');

      expect(statusOf(panel, 'lookbook')).toBe('rejected');
      await pressCard(panel, 'lookbook', 'assistant-cards-action-fold');
      expect(
        cardOf(panel, 'lookbook').querySelector('[data-testid="assistant-cards-action-note"]')
          ?.textContent,
      ).toContain('wrong cloak colour');
      hold.resolve();
      await eventually(panel, () => expect(find(panel, 'assistant-typing')).toBeNull());
    });
  });

  describe('rejecting a proposal', () => {
    it('rejects without a reason and does not call the assistant again', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      const panel = await mount(world);

      await rejectWith(panel, 'scripting', '');

      await eventually(panel, () => expect(statusOf(panel, 'scripting')).toBe('rejected'));
      expect(world.ipc.lastArgs('assistant_action_reject')).toMatchObject({
        sessionId: SESSION_ID,
        actionId: SCRIPT_ACTION,
        note: '',
      });
      expect(find(panel, 'assistant-typing')).toBeNull();
      expect(all(panel, 'assistant-message-assistant')).toHaveLength(1);
    });

    it('opens the reason form and closes it again on cancel', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      const panel = await mount(world);

      await pressCard(panel, 'scripting', 'assistant-cards-action-reject');
      expect(
        cardOf(panel, 'scripting').querySelector(
          '[data-testid="assistant-cards-action-reject-form"]',
        ),
      ).not.toBeNull();
      await writeReason(panel, 'scripting', 'too wordy');
      await pressCard(panel, 'scripting', 'assistant-cards-action-reject-cancel');

      expect(
        cardOf(panel, 'scripting').querySelector(
          '[data-testid="assistant-cards-action-reject-form"]',
        ),
      ).toBeNull();
      expect(statusOf(panel, 'scripting')).toBe('pending');
      expect(world.ipc.called('assistant_action_reject')).toBe(0);
    });

    it('streams the assistant answer to a rejection with a reason', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      world.assistant.reply.activities = ['diff_project_scripting(project 1)'];
      world.assistant.reply.text = 'Here is a shorter proposal.';
      const hold = deferred<void>();
      world.assistant.hold = hold;
      const panel = await mount(world);

      await rejectWith(panel, 'scripting', '  too wordy  ');

      await eventually(panel, () => {
        expect(find(panel, 'assistant-typing')).not.toBeNull();
        expect(liveLabels(panel)).toEqual(['diff_project_scripting(project 1)']);
        expect(find(panel, 'assistant-message-pending')).toBeNull();
      });
      expect(world.ipc.lastArgs('assistant_action_reject')).toMatchObject({
        actionId: SCRIPT_ACTION,
        note: 'too wordy',
      });
      hold.resolve();
      await eventually(panel, () => {
        expect(find(panel, 'assistant-typing')).toBeNull();
        expect(all(panel, 'assistant-message-assistant')).toHaveLength(2);
      });
      expect(statusOf(panel, 'scripting')).toBe('rejected');
    });

    it('keeps the rejection reason on the collapsed card', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      const panel = await mount(world);
      await rejectWith(panel, 'scripting', 'too wordy');
      await eventually(panel, () => expect(statusOf(panel, 'scripting')).toBe('rejected'));

      expect(
        cardOf(panel, 'scripting').querySelector('[data-testid="assistant-cards-action-note"]'),
      ).toBeNull();
      await pressCard(panel, 'scripting', 'assistant-cards-action-fold');

      const note = cardOf(panel, 'scripting').querySelector(
        '[data-testid="assistant-cards-action-note"]',
      );
      expect(note?.textContent).toContain('too wordy');
      expect(statusText(panel, 'scripting')).toBe(
        world.language.translate('assistant.card.status.rejected'),
      );
    });

    it('refetches the chat and shows the error when the answer fails', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      world.assistant.rejectFailure = 'agent offline';
      const panel = await mount(world);

      await rejectWith(panel, 'scripting', 'too wordy');

      await eventually(panel, () =>
        expect(text(panel, 'assistant-chat-error')).toContain(
          world.language.translate('assistant.error.send', { detail: 'agent offline' }),
        ),
      );
      expect(world.ipc.called('assistant_session_get')).toBe(2);
      expect(statusOf(panel, 'scripting')).toBe('pending');
    });

    it('rolls a plain rejection back when it fails', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      world.assistant.rejectFailure = 'storage locked';
      const panel = await mount(world);

      await rejectWith(panel, 'scripting', '');

      await eventually(panel, () =>
        expect(text(panel, 'assistant-chat-error')).toContain('storage locked'),
      );
      expect(statusOf(panel, 'scripting')).toBe('pending');
    });
  });

  describe('while an answer is being written', () => {
    it('ignores a decision on another card', async () => {
      const world = createAssistantWorld({ sessions: [cardSession()] });
      world.assistant.hold = deferred<void>();
      const panel = await mount(world);
      await rejectWith(panel, 'scripting', 'too wordy');
      await eventually(panel, () => expect(find(panel, 'assistant-typing')).not.toBeNull());

      await pressCard(panel, 'lookbook', 'assistant-cards-action-accept');

      expect(world.ipc.called('assistant_action_accept')).toBe(0);
      expect(statusOf(panel, 'lookbook')).toBe('pending');
      expect(find(panel, 'assistant-message-actions')?.getAttribute('aria-busy')).toBe('true');
    });
  });
});
