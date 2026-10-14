import {
  AssistantAction,
  AssistantActionStatus,
  AssistantLookbookAction,
  AssistantMessage,
  AssistantScope,
  AssistantScriptingAction,
  AssistantSession,
  AssistantSessionSummary,
  LookbookDiffRow,
  ScriptingDiffRow,
  ScriptingDiffSegment,
} from '@services/models/assistant.models';
import { AssistantEvent, projectScope } from '@services/models/assistant.models';
import { Script } from '@services/models/scripting.models';
import { DesktopIpcError } from '@shared/desktop/desktop-ipc-error';
import { vi } from 'vitest';

import { Deferred } from './deferred';
import { FakeIpc } from './fake-ipc';
import { FakeLookbook, LOOKBOOK_PROJECT_ID } from './lookbook-fixtures';
import { projectRow } from './project-fixtures';
import { AUDIOBOOK_PROJECT_ID, audiobookScript, castMember } from './scripting-fixtures';
import { chapterIdOf, chapterUnitWith, createScriptingWorld } from './scripting-fixtures';
import { scriptBlock, ScriptingWorld } from './scripting-fixtures';

type Args = Record<string, unknown> | undefined;

type Channel = { onmessage: (event: AssistantEvent) => void };

export const ARCHIVED_PROJECT_ID = 7;

export const WORKSPACE_SCOPE: AssistantScope = {
  kind: 'workspace',
  novelId: null,
  projectId: null,
};

export const NOVEL_SCOPE: AssistantScope = { kind: 'novel', novelId: 1, projectId: null };

export const REPLY_TEXT = 'Here is what I found.';

const ACTION_AT = '2026-12-02T10:00:00Z';

const DAY_MS = 24 * 60 * 60 * 1000;

const TITLE_LIMIT = 48;

const PREVIEW_LIMIT = 120;

export interface AssistantReply {
  actions: AssistantAction[];
  activities: string[];
  text: string;
}

export interface AssistantWorld extends ScriptingWorld {
  assistant: FakeAssistant;
  lookbook: FakeLookbook;
}

export interface AssistantWorldOptions {
  script?: Script | null;
  sessions?: AssistantSession[];
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function failure(command: string, code: string, detail: string): DesktopIpcError {
  return new DesktopIpcError(command, { code, detail });
}

function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function summaryOf(session: AssistantSession): AssistantSessionSummary {
  return {
    id: session.id,
    title: session.title,
    scope: session.scope,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    messageCount: session.messageCount,
    preview: session.preview,
  };
}

function hasMessageCount(session: AssistantSession): boolean {
  return session.messageCount > 0;
}

function isVisible(message: AssistantMessage): boolean {
  return !(message.role === 'user' && message.actionId !== null);
}

function hasAction(actionId: string, message: AssistantMessage): boolean {
  return message.actions.some((action) => action.id === actionId);
}

export function startOfToday(now = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

export function stampDaysAgo(days: number, now = new Date()): string {
  const base = days === 0 ? now.getTime() : startOfToday(now) - (days - 1) * DAY_MS - DAY_MS / 2;
  return new Date(base).toISOString();
}

export function userMessage(
  id: string,
  text: string,
  partial: Partial<AssistantMessage> = {},
): AssistantMessage {
  return {
    id,
    role: 'user',
    text,
    createdAt: ACTION_AT,
    activities: [],
    citations: [],
    actionId: null,
    actions: [],
    ...partial,
  };
}

export function botMessage(
  id: string,
  text: string,
  partial: Partial<AssistantMessage> = {},
): AssistantMessage {
  return { ...userMessage(id, text, partial), role: 'assistant' };
}

export function sessionRow(id: string, partial: Partial<AssistantSession> = {}): AssistantSession {
  const messages = partial.messages ?? [
    userMessage(`${id}-u`, `Question for ${id}`),
    botMessage(`${id}-a`, `Answer for ${id}`),
  ];
  return {
    id,
    title: `Chat ${id}`,
    scope: WORKSPACE_SCOPE,
    createdAt: ACTION_AT,
    updatedAt: ACTION_AT,
    messageCount: messages.length,
    preview: messages.at(-1)?.text ?? '',
    messages,
    ...partial,
  };
}

export function historySessions(now = new Date()): AssistantSession[] {
  return [
    sessionRow('s-today', {
      title: 'Plan the opening',
      updatedAt: stampDaysAgo(0, now),
      scope: WORKSPACE_SCOPE,
    }),
    sessionRow('s-yesterday', {
      title: 'Tighten chapter two',
      updatedAt: stampDaysAgo(1, now),
      scope: projectScope(AUDIOBOOK_PROJECT_ID),
    }),
    sessionRow('s-week', {
      title: 'Who is Lin',
      updatedAt: stampDaysAgo(4, now),
      scope: NOVEL_SCOPE,
    }),
    sessionRow('s-older', {
      title: 'Old brainstorm',
      updatedAt: stampDaysAgo(30, now),
      scope: WORKSPACE_SCOPE,
    }),
  ];
}

export function textSegments(
  ...parts: [ScriptingDiffSegment['kind'], string][]
): ScriptingDiffSegment[] {
  return parts.map(([kind, text]) => ({ kind, text }));
}

export function diffRow(
  op: ScriptingDiffRow['op'],
  id: string,
  text: string,
  partial: Partial<ScriptingDiffRow> = {},
): ScriptingDiffRow {
  const kind = op === 'added' ? 'added' : op === 'removed' ? 'removed' : 'same';
  return {
    op,
    block: scriptBlock(id, 'narration', text),
    segments: textSegments([kind, text]),
    fields: [],
    ...partial,
  };
}

export function scriptingRows(): ScriptingDiffRow[] {
  return [
    diffRow('same', 'b1', 'The road was long.'),
    diffRow('same', 'b2', 'Rain fell all night.'),
    diffRow('same', 'b3', 'Lin waited.'),
    diffRow('changed', 'b4', 'Lin spoke.', {
      block: scriptBlock('b4', 'dialogue', 'Lin spoke.', { who: 'lin', paren: 'softly' }),
      segments: textSegments(['same', 'Lin '], ['removed', 'whispered'], ['added', 'spoke']),
      fields: [
        { field: 'who', from: 'narr', to: 'lin' },
        { field: 'type', from: 'narration', to: 'dialogue' },
        { field: 'paren', from: '', to: 'softly' },
      ],
    }),
    diffRow('added', 'b5', 'Dawn came.'),
  ];
}

export function scriptingAction(
  id: string,
  partial: Partial<AssistantScriptingAction> = {},
): AssistantScriptingAction {
  return {
    id,
    kind: 'scripting',
    projectId: AUDIOBOOK_PROJECT_ID,
    unitId: chapterIdOf(1),
    unit: 'chapter',
    unitNo: 1,
    unitTitle: 'The Road',
    summary: 'Tighten the opening narration.',
    cast: [{ id: 'narr', name: 'Narrator', kind: 'narrator', c: -1 }, castMember('lin', 'Lin', 0)],
    diff: { stats: { added: 1, removed: 0, changed: 1 }, rows: scriptingRows() },
    incoming: [scriptBlock('b4', 'dialogue', 'Lin spoke.', { who: 'lin' })],
    status: 'pending',
    note: null,
    createdAt: ACTION_AT,
    ...partial,
  };
}

export function lookbookRows(): LookbookDiffRow[] {
  return [
    {
      target: 'entry',
      id: 'e-1',
      name: 'Lin',
      op: 'changed',
      segments: textSegments(['same', 'A ranger '], ['removed', 'in grey'], ['added', 'in green']),
    },
    {
      target: 'variant',
      id: 'v-2',
      name: 'Winter coat',
      op: 'added',
      segments: textSegments(['added', 'A heavy wool coat.']),
    },
    { target: 'variant', id: 'v-3', name: 'Festival', op: 'added', segments: [] },
  ];
}

export function lookbookAction(
  id: string,
  partial: Partial<AssistantLookbookAction> = {},
): AssistantLookbookAction {
  return {
    id,
    kind: 'lookbook',
    projectId: LOOKBOOK_PROJECT_ID,
    entryId: 'e-1',
    entryKind: 'character',
    entryName: 'Lin',
    summary: 'Describe the green cloak.',
    diff: { stats: { added: 2, removed: 0, changed: 1 }, rows: lookbookRows() },
    incoming: { entry: null, description: 'A ranger in green.', variants: [], added: [] },
    status: 'pending',
    note: null,
    createdAt: ACTION_AT,
    ...partial,
  };
}

export function stubTauriOpener() {
  const invoke = vi.fn(async () => undefined);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  return invoke;
}

export function actionStatus(action: AssistantAction, status: AssistantActionStatus) {
  return { ...action, status };
}

export class FakeAssistant {
  readonly sessions: AssistantSession[];
  reply: AssistantReply = { actions: [], activities: [], text: REPLY_TEXT };
  hold: Deferred<void> | null = null;
  decisionHold: Deferred<void> | null = null;
  sendFailure: string | null = null;
  createFailure: string | null = null;
  acceptFailure: string | null = null;
  rejectFailure: string | null = null;
  openFailure: string | null = null;
  deleteFailure: string | null = null;
  private clock = 0;
  private nextSession = 100;
  private nextMessage = 1000;

  constructor(
    readonly ipc: FakeIpc,
    seed: AssistantSession[],
  ) {
    this.sessions = clone(seed);
    this.register();
  }

  session(id: string): AssistantSession | undefined {
    return this.sessions.find((item) => item.id === id);
  }

  activity(label: string): void {
    this.ipc.emit({ kind: 'activity', label });
  }

  private tick(): string {
    this.clock += 1;
    return new Date(Date.now() + this.clock * 1000).toISOString();
  }

  private require(command: string, id: string): AssistantSession {
    const found = this.session(id);
    if (!found) {
      throw failure(command, 'not_found', `session ${id} not found`);
    }
    return found;
  }

  private list(): AssistantSessionSummary[] {
    return this.sessions.filter(hasMessageCount).map(summaryOf);
  }

  private get(args: Args): AssistantSession {
    if (this.openFailure) {
      throw failure('assistant_session_get', 'not_found', this.openFailure);
    }
    return clone(this.require('assistant_session_get', String(args?.['id'])));
  }

  private create(args: Args): AssistantSession {
    if (this.createFailure) {
      throw failure('assistant_session_create', 'storage', this.createFailure);
    }
    this.nextSession += 1;
    const stamp = this.tick();
    const created = sessionRow(`s-${this.nextSession}`, {
      title: '',
      scope: args?.['scope'] as AssistantScope,
      createdAt: stamp,
      updatedAt: stamp,
      messages: [],
    });
    this.sessions.push(created);
    return clone(created);
  }

  private nextMessageId(): string {
    this.nextMessage += 1;
    return `m-${this.nextMessage}`;
  }

  private emitActivities(args: Args): void {
    const channel = args?.['onEvent'] as Channel | undefined;
    for (const label of this.reply.activities) {
      channel?.onmessage({ kind: 'activity', label });
    }
  }

  private appendReply(session: AssistantSession): void {
    session.messages.push(
      botMessage(this.nextMessageId(), this.reply.text, {
        activities: [...this.reply.activities],
        actions: clone(this.reply.actions),
        createdAt: this.tick(),
      }),
    );
    session.preview = clip(this.reply.text, PREVIEW_LIMIT);
    session.updatedAt = this.tick();
  }

  private async send(args: Args): Promise<AssistantSession> {
    const session = this.require('assistant_message_send', String(args?.['sessionId']));
    this.emitActivities(args);
    await this.hold?.promise;
    if (this.sendFailure) {
      throw failure('assistant_message_send', 'agent', this.sendFailure);
    }
    const text = String(args?.['text']);
    session.messages.push(userMessage(this.nextMessageId(), text, { createdAt: this.tick() }));
    session.title ||= clip(text.split('\n')[0], TITLE_LIMIT);
    this.appendReply(session);
    session.messageCount = session.messages.filter(isVisible).length;
    return clone(session);
  }

  private findAction(session: AssistantSession, actionId: string): AssistantAction {
    const message = session.messages.find(hasAction.bind(null, actionId));
    const action = message?.actions.find((item) => item.id === actionId);
    if (!action) {
      throw failure('assistant_action', 'not_found', `action ${actionId} not found`);
    }
    return action;
  }

  private async accept(args: Args): Promise<AssistantSession> {
    const session = this.require('assistant_action_accept', String(args?.['sessionId']));
    await this.decisionHold?.promise;
    if (this.acceptFailure) {
      throw failure('assistant_action_accept', 'storage', this.acceptFailure);
    }
    const action = this.findAction(session, String(args?.['actionId']));
    action.status = 'accepted';
    return clone(session);
  }

  private async rejectAction(args: Args): Promise<AssistantSession> {
    const session = this.require('assistant_action_reject', String(args?.['sessionId']));
    const note = String(args?.['note'] ?? '').trim();
    const action = this.findAction(session, String(args?.['actionId']));
    await this.decisionHold?.promise;
    if (note !== '') {
      this.emitActivities(args);
      await this.hold?.promise;
    }
    if (this.rejectFailure) {
      throw failure('assistant_action_reject', 'agent', this.rejectFailure);
    }
    action.status = 'rejected';
    action.note = note === '' ? null : note;
    if (note !== '') {
      session.messages.push(
        userMessage(this.nextMessageId(), `<action-answer>${note}</action-answer>`, {
          actionId: action.id,
        }),
      );
      this.appendReply(session);
      session.messageCount = session.messages.filter(isVisible).length;
    }
    return clone(session);
  }

  private remove(args: Args): null {
    if (this.deleteFailure) {
      throw failure('assistant_session_delete', 'storage', this.deleteFailure);
    }
    const found = this.require('assistant_session_delete', String(args?.['id']));
    this.sessions.splice(this.sessions.indexOf(found), 1);
    return null;
  }

  private register(): void {
    this.ipc
      .on('assistant_session_list', this.list.bind(this))
      .on('assistant_session_get', this.get.bind(this))
      .on('assistant_session_create', this.create.bind(this))
      .on('assistant_message_send', this.send.bind(this))
      .on('assistant_action_accept', this.accept.bind(this))
      .on('assistant_action_reject', this.rejectAction.bind(this))
      .on('assistant_session_delete', this.remove.bind(this));
  }
}

export function createAssistantWorld(options: AssistantWorldOptions = {}): AssistantWorld {
  const script =
    options.script === undefined
      ? audiobookScript([
          chapterUnitWith(1, [scriptBlock('b1', 'narration', 'The road was long.')]),
        ])
      : options.script;
  const world = createScriptingWorld({ script });
  world.projects.rows.push(
    projectRow(ARCHIVED_PROJECT_ID, 'Old Archive', { archived: true, modules: [] }),
  );
  const lookbook = new FakeLookbook(world.ipc, null);
  const assistant = new FakeAssistant(world.ipc, options.sessions ?? []);
  return { ...world, assistant, lookbook };
}
