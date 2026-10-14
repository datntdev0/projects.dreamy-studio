import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AssistantContextService } from '@services/assistant-context.service';
import { projectScope } from '@services/models/assistant.models';
import { displayName } from '@services/models/novel.models';
import { DialogHost } from '@shared/dialogs/dialog-host.component';
import { describe, expect, it } from 'vitest';

import {
  createAssistantWorld,
  historySessions,
  REPLY_TEXT,
} from '../../../testing/assistant-fixtures';
import { ARCHIVED_PROJECT_ID, AssistantWorld } from '../../../testing/assistant-fixtures';
import { deferred } from '../../../testing/deferred';
import { all, eventually, find, flush, isDisabled, pick, press } from '../../../testing/dom';
import { text, type } from '../../../testing/dom';
import { NOVEL } from '../../../testing/novel-fixtures';
import { enterWorkspace } from '../../../testing/novel-fixtures';
import {
  AUDIOBOOK_PROJECT_ID,
  FILM_PROJECT_ID,
  pressKey,
} from '../../../testing/scripting-fixtures';
import { lastToast } from '../../../testing/toasts';
import { AssistantService } from '../assistant.service';
import { AssistantChatInspectorPanel } from './inspector.panel';

interface Screen {
  confirm: ComponentFixture<DialogHost>;
  panel: ComponentFixture<AssistantChatInspectorPanel>;
}

const SESSION_ROW = 'assistant-session';

async function mount(): Promise<Screen> {
  await enterWorkspace();
  const panel = TestBed.createComponent(AssistantChatInspectorPanel);
  const confirm = TestBed.createComponent(DialogHost);
  await flush(panel);
  await eventually(panel, () => expect(TestBed.inject(AssistantService).loaded()).toBe(true));
  await flush(confirm);
  return { confirm, panel };
}

async function ask(screen: Screen, message: string): Promise<void> {
  await type(screen.panel, 'assistant-field', message);
  await press(screen.panel, 'assistant-send');
}

async function openHistory(screen: Screen): Promise<void> {
  TestBed.inject(AssistantService).showSessions();
  await flush(screen.panel);
}

function view(screen: Screen): string | undefined {
  return find(screen.panel, 'assistant-panel')?.dataset['view'];
}

function field(screen: Screen): HTMLTextAreaElement {
  return find(screen.panel, 'assistant-field') as HTMLTextAreaElement;
}

function rowOf(screen: Screen, id: string): HTMLElement | undefined {
  return all(screen.panel, SESSION_ROW).find((row) => row.dataset['sessionId'] === id);
}

function listedIds(screen: Screen): (string | undefined)[] {
  return all(screen.panel, SESSION_ROW).map((row) => row.dataset['sessionId']);
}

async function pressIn(screen: Screen, id: string, testId: string): Promise<void> {
  const row = rowOf(screen, id);
  const target = row?.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (!target) {
    throw new Error(`nothing to press for ${testId} in ${id}`);
  }
  target.click();
  await flush(screen.panel);
}

function optionValues(screen: Screen): (string | undefined)[] {
  return all(screen.panel, 'picker-option').map((option) => option.dataset['value']);
}

async function confirmDialog(screen: Screen): Promise<void> {
  await press(screen.confirm, 'dialog-host-accept');
}

function recentIds(screen: Screen): (string | undefined)[] {
  return all(screen.panel, 'assistant-recent-item').map((item) => item.dataset['sessionId']);
}

async function openSession(screen: Screen, id: string): Promise<void> {
  await openHistory(screen);
  await pressIn(screen, id, 'assistant-session-open');
  await eventually(screen.panel, () =>
    expect(find(screen.panel, 'assistant-chat-loading')).toBeNull(),
  );
}

function liveLabels(screen: Screen): string[] {
  return all(screen.panel, 'assistant-live-activity').map((item) => item.textContent?.trim() ?? '');
}

function worldWithHistory(): AssistantWorld {
  return createAssistantWorld({ sessions: historySessions() });
}

describe('AssistantChatInspectorPanel', () => {
  describe('start screen', () => {
    it('offers the workspace, the novels and the active projects as scopes', async () => {
      createAssistantWorld();
      const screen = await mount();

      const values = optionValues(screen);

      expect(values).toContain('workspace');
      expect(values).toContain(`novel-${NOVEL.id}`);
      expect(values).toContain(`project-${FILM_PROJECT_ID}`);
      expect(values).not.toContain(`project-${ARCHIVED_PROJECT_ID}`);
    });

    it('hides the recent list until a chat has been answered', async () => {
      createAssistantWorld();
      const screen = await mount();

      expect(find(screen.panel, 'assistant-start')).not.toBeNull();
      expect(find(screen.panel, 'assistant-recent')).toBeNull();
    });

    it('lists the three most recent chats with the total in the see-all link', async () => {
      const world = worldWithHistory();
      const screen = await mount();

      expect(recentIds(screen)).toEqual(['s-today', 's-yesterday', 's-week']);
      expect(text(screen.panel, 'assistant-recent-all')).toBe(
        world.language.translate('assistant.recent.all', { count: 4 }),
      );
    });

    it('opens a recent chat in the thread', async () => {
      createAssistantWorld({ sessions: historySessions() });
      const screen = await mount();

      await press(screen.panel, 'assistant-recent-item');
      await eventually(screen.panel, () => expect(view(screen)).toBe('chat'));

      await eventually(screen.panel, () =>
        expect(text(screen.panel, 'assistant-chat-title')).toBe('Plan the opening'),
      );
      expect(all(screen.panel, 'assistant-message-user')).toHaveLength(1);
      expect(all(screen.panel, 'assistant-message-assistant')).toHaveLength(1);
    });

    it('creates the chat in the scope that was picked', async () => {
      const world = createAssistantWorld();
      const screen = await mount();

      await pick(screen.panel, 'assistant-scope-picker', `project-${FILM_PROJECT_ID}`);
      await ask(screen, 'Review the film outline');

      await eventually(screen.panel, () => expect(view(screen)).toBe('chat'));
      expect(world.ipc.lastArgs('assistant_session_create')).toEqual({
        scope: projectScope(FILM_PROJECT_ID),
      });
      expect(find(screen.panel, 'assistant-chat-scope-chip')?.dataset['scope']).toBe('project');
    });

    it('creates the chat in a novel scope with the novel name on the chip', async () => {
      const world = createAssistantWorld();
      const screen = await mount();

      await pick(screen.panel, 'assistant-scope-picker', `novel-${NOVEL.id}`);
      await ask(screen, 'Who is Lin?');

      await eventually(screen.panel, () => expect(view(screen)).toBe('chat'));
      expect(world.ipc.lastArgs('assistant_session_create')).toEqual({
        scope: { kind: 'novel', novelId: NOVEL.id, projectId: null },
      });
      expect(text(screen.panel, 'assistant-chat-scope-chip')).toContain(displayName(NOVEL));
    });
  });

  describe('composer', () => {
    it('sends the typed message with Enter and clears the field', async () => {
      const world = createAssistantWorld();
      const screen = await mount();

      await type(screen.panel, 'assistant-field', 'Who is Lin?');
      await pressKey(screen.panel, 'assistant-field', 'Enter');

      await eventually(screen.panel, () =>
        expect(text(screen.panel, 'assistant-message-text')).toContain(REPLY_TEXT),
      );
      expect(world.ipc.lastArgs('assistant_message_send')).toMatchObject({ text: 'Who is Lin?' });
      expect(text(screen.panel, 'assistant-message-bubble')).toBe('Who is Lin?');
      expect(field(screen).value).toBe('');
    });

    it('keeps Shift+Enter for a new line instead of sending', async () => {
      const world = createAssistantWorld();
      const screen = await mount();

      await type(screen.panel, 'assistant-field', 'first line');
      await pressKey(screen.panel, 'assistant-field', 'Enter', { shiftKey: true });

      expect(world.ipc.called('assistant_message_send')).toBe(0);
      expect(view(screen)).toBe('start');
    });

    it('does not send while an input method is composing', async () => {
      const world = createAssistantWorld();
      const screen = await mount();

      await type(screen.panel, 'assistant-field', 'xin chao');
      await pressKey(screen.panel, 'assistant-field', 'Enter', { isComposing: true });

      expect(world.ipc.called('assistant_message_send')).toBe(0);
    });

    it('does not send an empty or blank message', async () => {
      const world = createAssistantWorld();
      const screen = await mount();

      expect(isDisabled(screen.panel, 'assistant-send')).toBe(true);
      await type(screen.panel, 'assistant-field', '   ');
      await pressKey(screen.panel, 'assistant-field', 'Enter');

      expect(isDisabled(screen.panel, 'assistant-send')).toBe(true);
      expect(world.ipc.called('assistant_session_create')).toBe(0);
      expect(world.ipc.called('assistant_message_send')).toBe(0);
    });
  });

  describe('while the assistant answers', () => {
    it('shows the pending message, the typing state and the live activities', async () => {
      const world = createAssistantWorld();
      world.assistant.reply.activities = ['read_novel(novel 1)', 'search_novel(Lin)'];
      world.assistant.hold = deferred<void>();
      const screen = await mount();

      await ask(screen, 'Who is Lin?');

      await eventually(screen.panel, () => {
        expect(text(screen.panel, 'assistant-message-pending-bubble')).toBe('Who is Lin?');
        expect(find(screen.panel, 'assistant-typing')).not.toBeNull();
        expect(liveLabels(screen)).toEqual(['read_novel(novel 1)', 'search_novel(Lin)']);
        expect(text(screen.panel, 'assistant-live-count')).toContain('2');
      });
      expect(isDisabled(screen.panel, 'assistant-send')).toBe(true);
    });

    it('ignores another message until the answer arrives', async () => {
      const world = createAssistantWorld();
      world.assistant.hold = deferred<void>();
      const screen = await mount();

      await ask(screen, 'First question');
      await eventually(screen.panel, () =>
        expect(find(screen.panel, 'assistant-typing')).not.toBeNull(),
      );
      await type(screen.panel, 'assistant-field', 'Second question');
      await pressKey(screen.panel, 'assistant-field', 'Enter');

      expect(world.ipc.called('assistant_message_send')).toBe(1);
      expect(field(screen).value).toBe('Second question');
    });

    it('swaps the pending state for the answer with its tool calls', async () => {
      const world = createAssistantWorld();
      world.assistant.reply.activities = ['read_novel(novel 1)', 'search_novel(Lin)'];
      const hold = deferred<void>();
      world.assistant.hold = hold;
      const screen = await mount();

      await ask(screen, 'Who is Lin?');
      await eventually(screen.panel, () =>
        expect(find(screen.panel, 'assistant-typing')).not.toBeNull(),
      );
      hold.resolve();

      await eventually(screen.panel, () => {
        expect(find(screen.panel, 'assistant-typing')).toBeNull();
        expect(find(screen.panel, 'assistant-message-pending')).toBeNull();
        expect(all(screen.panel, 'assistant-message-assistant')).toHaveLength(1);
      });
      expect(text(screen.panel, 'assistant-message-activities-summary')).toContain(
        world.language.translate('assistant.chat.activities', { count: 2 }),
      );
      expect(text(screen.panel, 'assistant-chat-title')).toBe('Who is Lin?');
      expect(text(screen.panel, 'assistant-chat-count')).toBe(
        world.language.translate('assistant.history.messages', { count: 2 }),
      );
    });

    it('restores the draft and shows the error when the answer fails', async () => {
      const world = createAssistantWorld();
      world.assistant.sendFailure = 'agent offline';
      const screen = await mount();

      await ask(screen, 'Who is Lin?');

      await eventually(screen.panel, () =>
        expect(text(screen.panel, 'assistant-chat-error')).toContain(
          world.language.translate('assistant.error.send', { detail: 'agent offline' }),
        ),
      );
      expect(field(screen).value).toBe('Who is Lin?');
      expect(find(screen.panel, 'assistant-typing')).toBeNull();
      expect(all(screen.panel, 'assistant-message-assistant')).toHaveLength(0);
    });

    it('goes back to the start screen when the chat cannot be created', async () => {
      const world = createAssistantWorld();
      world.assistant.createFailure = 'database locked';
      const screen = await mount();

      await ask(screen, 'Who is Lin?');

      await eventually(screen.panel, () => expect(view(screen)).toBe('start'));
      expect(text(screen.panel, 'assistant-start-error')).toContain(
        world.language.translate('assistant.error.send', { detail: 'database locked' }),
      );
      expect(field(screen).value).toBe('Who is Lin?');
    });

    it('dismisses the error banner', async () => {
      const world = createAssistantWorld();
      world.assistant.createFailure = 'database locked';
      const screen = await mount();
      await ask(screen, 'Who is Lin?');
      await eventually(screen.panel, () =>
        expect(find(screen.panel, 'assistant-start-error')).not.toBeNull(),
      );

      await press(screen.panel, 'assistant-start-error-dismiss');

      expect(find(screen.panel, 'assistant-start-error')).toBeNull();
    });
  });

  describe('starting a chat from the app', () => {
    it('opens the start screen with the draft and scope handed over', async () => {
      const world = createAssistantWorld();
      const screen = await mount();

      TestBed.inject(AssistantContextService).startWith(
        projectScope(FILM_PROJECT_ID),
        'Review chapter 1',
      );
      await flush(screen.panel);

      expect(view(screen)).toBe('start');
      expect(field(screen).value).toBe('Review chapter 1');
      await press(screen.panel, 'assistant-send');
      await eventually(screen.panel, () => expect(view(screen)).toBe('chat'));
      expect(world.ipc.lastArgs('assistant_session_create')).toEqual({
        scope: projectScope(FILM_PROJECT_ID),
      });
    });

    it('leaves the open chat for a fresh start screen', async () => {
      createAssistantWorld({ sessions: historySessions() });
      const screen = await mount();
      await press(screen.panel, 'assistant-recent-item');
      await eventually(screen.panel, () => expect(view(screen)).toBe('chat'));

      TestBed.inject(AssistantContextService).startWith(projectScope(FILM_PROJECT_ID), 'Next');
      await flush(screen.panel);

      expect(view(screen)).toBe('start');
      expect(field(screen).value).toBe('Next');
    });

    it('starts a new chat from the thread header', async () => {
      createAssistantWorld({ sessions: historySessions() });
      const screen = await mount();
      await press(screen.panel, 'assistant-recent-item');
      await eventually(screen.panel, () => expect(view(screen)).toBe('chat'));

      await press(screen.panel, 'assistant-chat-new');

      expect(view(screen)).toBe('start');
      expect(field(screen).value).toBe('');
    });
  });

  describe('history', () => {
    it('groups the chats by the day they were last updated', async () => {
      const world = worldWithHistory();
      const screen = await mount();

      await openHistory(screen);

      const groups = all(screen.panel, 'assistant-sessions-group');
      expect(groups.map((group) => group.dataset['group'])).toEqual([
        'today',
        'yesterday',
        'week',
        'older',
      ]);
      expect(
        all(screen.panel, 'assistant-sessions-group-label').map((label) =>
          label.textContent?.trim(),
        ),
      ).toEqual([
        world.language.translate('assistant.history.today'),
        world.language.translate('assistant.history.yesterday'),
        world.language.translate('assistant.history.week'),
        world.language.translate('assistant.history.older'),
      ]);
      expect(text(screen.panel, 'assistant-sessions-count')).toBe('4');
    });

    it('filters the chats by title and by preview', async () => {
      worldWithHistory();
      const screen = await mount();
      await openHistory(screen);

      await type(screen.panel, 'assistant-sessions-search', 'chapter');
      expect(listedIds(screen)).toEqual(['s-yesterday']);

      await type(screen.panel, 'assistant-sessions-search', 'answer for s-week');
      expect(listedIds(screen)).toEqual(['s-week']);
    });

    it('explains when nothing matches and clears the filters', async () => {
      const world = worldWithHistory();
      const screen = await mount();
      await openHistory(screen);

      await type(screen.panel, 'assistant-sessions-search', 'zzz');

      expect(text(screen.panel, 'assistant-sessions-nomatch')).toContain(
        world.language.translate('assistant.history.noMatch'),
      );
      await press(screen.panel, 'assistant-sessions-clear');
      expect(listedIds(screen)).toHaveLength(4);
    });

    it('filters the chats by scope', async () => {
      worldWithHistory();
      const screen = await mount();
      await openHistory(screen);

      await pick(screen.panel, 'assistant-scope-picker', 'workspace');
      expect(listedIds(screen)).toEqual(['s-today', 's-older']);

      await pick(screen.panel, 'assistant-scope-picker', `project-${AUDIOBOOK_PROJECT_ID}`);
      expect(listedIds(screen)).toEqual(['s-yesterday']);

      await pick(screen.panel, 'assistant-scope-picker', `novel-${NOVEL.id}`);
      expect(listedIds(screen)).toEqual(['s-week']);

      await pick(screen.panel, 'assistant-scope-picker', 'all');
      expect(listedIds(screen)).toHaveLength(4);
    });

    it('opens a chat with its messages and scope', async () => {
      worldWithHistory();
      const screen = await mount();

      await openSession(screen, 's-week');

      expect(view(screen)).toBe('chat');
      expect(text(screen.panel, 'assistant-chat-title')).toBe('Who is Lin');
      expect(find(screen.panel, 'assistant-chat-scope-chip')?.dataset['scope']).toBe('novel');
      expect(all(screen.panel, 'assistant-message-user')).toHaveLength(1);
    });

    it('shows a loading state while the chat is opening', async () => {
      const world = worldWithHistory();
      const screen = await mount();
      await openHistory(screen);
      const gate = deferred<void>();
      world.ipc.on('assistant_session_get', async () => {
        await gate.promise;
        return world.assistant.session('s-week');
      });

      await pressIn(screen, 's-week', 'assistant-session-open');

      expect(find(screen.panel, 'assistant-chat-loading')).not.toBeNull();
      gate.resolve();
      await eventually(screen.panel, () =>
        expect(find(screen.panel, 'assistant-chat-loading')).toBeNull(),
      );
    });

    it('reports a chat that cannot be opened and stays in the history', async () => {
      const world = worldWithHistory();
      world.assistant.openFailure = 'chat is gone';
      const screen = await mount();
      await openHistory(screen);

      await pressIn(screen, 's-week', 'assistant-session-open');

      await eventually(screen.panel, () => expect(view(screen)).toBe('sessions'));
      expect(lastToast(world.toasts)).toMatchObject({
        message: world.language.translate('assistant.error.open', { detail: 'chat is gone' }),
        tone: 'danger',
      });
    });

    it('goes back from the history to the start screen', async () => {
      createAssistantWorld({ sessions: historySessions() });
      const screen = await mount();
      await openHistory(screen);

      await press(screen.panel, 'assistant-sessions-back');

      expect(view(screen)).toBe('start');
    });

    it('invites the user to start a chat when there is no history', async () => {
      createAssistantWorld();
      const screen = await mount();
      await openHistory(screen);

      expect(find(screen.panel, 'assistant-sessions-empty')).not.toBeNull();
      await press(screen.panel, 'assistant-sessions-empty-new');

      expect(view(screen)).toBe('start');
    });

    it('shows a load error and retries', async () => {
      const world = createAssistantWorld();
      world.ipc.fail('assistant_session_list', { code: 'io', detail: 'disk offline' });
      await enterWorkspace();
      const panel = TestBed.createComponent(AssistantChatInspectorPanel);
      await flush(panel);
      await eventually(panel, () => expect(TestBed.inject(AssistantService).loading()).toBe(false));
      TestBed.inject(AssistantService).showSessions();
      await flush(panel);

      expect(text(panel, 'assistant-sessions-error')).toContain(
        world.language.translate('assistant.error.load', { detail: 'disk offline' }),
      );
      world.ipc.on('assistant_session_list', () => []);
      await press(panel, 'assistant-sessions-retry');

      await eventually(panel, () => expect(find(panel, 'assistant-sessions-empty')).not.toBeNull());
    });
  });

  describe('deleting a chat', () => {
    it('asks first and removes the chat after confirmation', async () => {
      const world = worldWithHistory();
      const screen = await mount();
      await openHistory(screen);

      await pressIn(screen, 's-older', 'assistant-session-delete');

      expect(text(screen.confirm, 'dialog-host-name')).toBe('Old brainstorm');
      expect(text(screen.confirm, 'dialog-host-warning')).toBe(
        world.language.translate('assistant.delete.warn'),
      );
      expect(world.ipc.called('assistant_session_delete')).toBe(0);
      await confirmDialog(screen);

      await eventually(screen.panel, () => expect(rowOf(screen, 's-older')).toBeUndefined());
      expect(world.ipc.lastArgs('assistant_session_delete')).toEqual({ id: 's-older' });
      expect(lastToast(world.toasts)?.message).toBe(
        world.language.translate('assistant.toast.deleted', { title: 'Old brainstorm' }),
      );
      expect(listedIds(screen)).toHaveLength(3);
    });

    it('keeps the chat when the confirmation is cancelled', async () => {
      const world = worldWithHistory();
      const screen = await mount();
      await openHistory(screen);
      await pressIn(screen, 's-older', 'assistant-session-delete');

      await press(screen.confirm, 'dialog-host-cancel');

      expect(world.ipc.called('assistant_session_delete')).toBe(0);
      expect(rowOf(screen, 's-older')).toBeDefined();
    });

    it('keeps the chat and explains why when deleting fails', async () => {
      const world = worldWithHistory();
      world.assistant.deleteFailure = 'disk offline';
      const screen = await mount();
      await openHistory(screen);
      await pressIn(screen, 's-older', 'assistant-session-delete');

      await confirmDialog(screen);

      await eventually(screen.confirm, () =>
        expect(text(screen.confirm, 'dialog-host-error')).toContain(
          world.language.translate('assistant.error.delete', { detail: 'disk offline' }),
        ),
      );
      expect(rowOf(screen, 's-older')).toBeDefined();
    });

    it('returns to the history after deleting the open chat', async () => {
      const world = worldWithHistory();
      const screen = await mount();
      await openSession(screen, 's-today');

      await press(screen.panel, 'assistant-chat-delete');
      await confirmDialog(screen);

      await eventually(screen.panel, () => expect(view(screen)).toBe('sessions'));
      expect(world.ipc.lastArgs('assistant_session_delete')).toEqual({ id: 's-today' });
      expect(rowOf(screen, 's-today')).toBeUndefined();
    });

    it('returns to the start screen after deleting the last chat', async () => {
      createAssistantWorld({ sessions: [historySessions()[0]] });
      const screen = await mount();
      await press(screen.panel, 'assistant-recent-item');
      await eventually(screen.panel, () => expect(view(screen)).toBe('chat'));

      await press(screen.panel, 'assistant-chat-delete');
      await confirmDialog(screen);

      await eventually(screen.panel, () => expect(view(screen)).toBe('start'));
    });
  });
});
