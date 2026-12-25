import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { TabsService } from '@layout/tabs.service';
import { AssistantContextService } from '@services/assistant-context.service';
import { LookbookContextService } from '@services/lookbook-context.service';
import { AssistantActionAnswer, AssistantEvent } from '@services/models/assistant.models';
import { AssistantAction, AssistantScope } from '@services/models/assistant.models';
import { AssistantSession, AssistantSessionSummary } from '@services/models/assistant.models';
import { AssistantStartRequest, novelScope, projectScope } from '@services/models/assistant.models';
import { displayName } from '@services/models/novel.models';
import { toNovelError } from '@services/models/novel.models';
import { NovelContextService } from '@services/novel-context.service';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';
import { StorybookContextService } from '@services/production-storybook-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import type { Channel } from '@tauri-apps/api/core';

import { AssistantRequest, AssistantView } from './assistant.models';
import { answeredAction, compareRecentFirst, NOVEL_SCOPES } from './assistant.rules';
import { RECENT_SESSIONS, WORKSPACE_SCOPE } from './assistant.rules';
import { sessionWithAction } from './assistant.rules';

const SCOPE_ICONS: Record<AssistantScope['kind'], string> = {
  workspace: 'globe',
  novel: 'book',
  project: 'folder',
};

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

@Injectable({ providedIn: 'root' })
export class AssistantService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly dialogs = inject(DialogService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly novels = inject(NovelContextService);
  private readonly projects = inject(ProjectContextService);
  private readonly scripting = inject(ScriptingContextService);
  private readonly lookbook = inject(LookbookContextService);
  private readonly storybook = inject(StorybookContextService);
  private readonly tabs = inject(TabsService);
  private readonly assistantContext = inject(AssistantContextService);
  private handledStart = 0;
  private readonly workspace = inject(WorkspaceContextService);
  private readonly items = signal<AssistantSessionSummary[]>([]);
  private epoch = 0;
  private workspacePath: string | null | undefined = undefined;

  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly view = signal<AssistantView>('start');
  readonly active = signal<AssistantSession | null>(null);
  readonly opening = signal(false);
  readonly sending = signal(false);
  readonly pendingText = signal<string | null>(null);
  readonly liveActivities = signal<string[]>([]);
  readonly sendError = signal<string | null>(null);
  readonly draft = signal('');
  readonly draftScope = signal<AssistantScope>(WORKSPACE_SCOPE);
  readonly sessions = computed(this.buildSessions.bind(this));
  readonly recent = computed(this.buildRecent.bind(this));

  constructor() {
    effect(this.syncWorkspace.bind(this));
    effect(this.syncStartRequest.bind(this));
  }

  async ensureLoaded(): Promise<void> {
    if (!this.loaded() && !this.loading()) {
      await this.load();
    }
  }

  async load(): Promise<void> {
    const epoch = this.epoch;
    this.loading.set(true);
    this.error.set(null);
    try {
      await Promise.all([this.novels.ensureLoaded(), this.projects.ensureLoaded()]);
      const rows = await this.ipc.invoke<AssistantSessionSummary[]>('assistant_session_list');
      if (epoch === this.epoch) {
        this.items.set(rows ?? []);
        this.loaded.set(true);
      }
    } catch (cause) {
      if (epoch === this.epoch) {
        this.error.set(toNovelError(cause).detail);
      }
    } finally {
      if (epoch === this.epoch) {
        this.loading.set(false);
      }
    }
  }

  contextScope(): AssistantScope {
    if (!NOVEL_SCOPES) {
      return WORKSPACE_SCOPE;
    }
    const tab = this.tabs.active();
    const novelId = tab.novelId ?? this.novels.selectedId();
    if (novelId !== null && this.novels.novelById(novelId)) {
      return novelScope(novelId);
    }
    return tab.projectId !== null && this.projects.projectById(tab.projectId)
      ? projectScope(tab.projectId)
      : WORKSPACE_SCOPE;
  }

  startNew(): void {
    this.startWith(this.contextScope());
  }

  startWith(scope: AssistantScope, draft = ''): void {
    this.active.set(null);
    this.sendError.set(null);
    this.draft.set(draft);
    this.draftScope.set(scope);
    this.view.set('start');
  }

  showSessions(): void {
    this.view.set('sessions');
  }

  back(): void {
    this.view.set(this.active() && this.view() === 'sessions' ? 'chat' : 'start');
  }

  chooseScope(scope: AssistantScope): void {
    this.draftScope.set(scope);
  }

  async open(id: string): Promise<void> {
    if (this.active()?.id === id) {
      this.view.set('chat');
      return;
    }
    const epoch = this.epoch;
    this.opening.set(true);
    this.sendError.set(null);
    this.draft.set('');
    this.view.set('chat');
    try {
      const session = await this.ipc.invoke<AssistantSession>('assistant_session_get', { id });
      if (epoch === this.epoch) {
        this.active.set(session);
      }
    } catch (cause) {
      if (epoch === this.epoch) {
        this.active.set(null);
        this.view.set('sessions');
        this.toasts.show(
          this.languageService.translate('assistant.error.open', {
            detail: toNovelError(cause).detail,
          }),
          'danger',
        );
      }
    } finally {
      if (epoch === this.epoch) {
        this.opening.set(false);
      }
    }
  }

  send(text: string): Promise<boolean> {
    const body = text.trim();
    if (body === '' || this.sending()) {
      return Promise.resolve(false);
    }
    this.view.set('chat');
    return this.exchange(body, this.sendText.bind(this, body), null);
  }

  answer(action: AssistantAction, answer: AssistantActionAnswer): Promise<boolean> {
    const session = this.active();
    if (!session || this.sending() || action.status !== 'pending') {
      return Promise.resolve(false);
    }
    const note = answer.note.trim();
    const restore = this.patchAction.bind(this, session.id, action);
    this.patchAction(session.id, answeredAction(action, answer));
    if (answer.decision === 'accept') {
      return this.decide(this.acceptAction.bind(this, session.id, action), restore);
    }
    const reject = this.rejectAction.bind(this, session.id, action, note);
    return note === ''
      ? this.decide(reject, restore)
      : this.exchange(null, reject, this.resync.bind(this, session.id));
  }

  dismissError(): void {
    this.sendError.set(null);
  }

  confirmDelete(id: string): Promise<boolean> {
    const session = this.items().find((item) => item.id === id);
    if (!session) {
      return Promise.resolve(false);
    }
    return this.dialogs.ask({
      title: this.languageService.translate('assistant.delete.title'),
      eyebrow: this.languageService.translate('common.assistant'),
      closeLabel: this.languageService.translate('common.close'),
      items: [
        {
          name: session.title,
          meta: this.languageService.translate('assistant.delete.meta', {
            scope: this.scopeLabel(session.scope),
            count: session.messageCount,
          }),
          icon: 'spark',
        },
      ],
      warning: this.languageService.translate('assistant.delete.warn'),
      confirmLabel: this.languageService.translate('assistant.delete.short'),
      confirmIcon: 'trash',
      onConfirm: this.remove.bind(this, session),
    });
  }

  scopeLabel(scope: AssistantScope): string {
    if (scope.kind === 'project' && scope.projectId !== null) {
      return this.projects.projectById(scope.projectId)?.name ?? `#${scope.projectId}`;
    }
    if (scope.kind === 'novel' && scope.novelId !== null) {
      const novel = this.novels.novelById(scope.novelId);
      return novel ? displayName(novel) : `#${scope.novelId}`;
    }
    return this.languageService.translate('assistant.scope.workspace');
  }

  scopeIcon(scope: AssistantScope): string {
    return SCOPE_ICONS[scope.kind];
  }

  reset(): void {
    this.epoch += 1;
    this.items.set([]);
    this.loaded.set(false);
    this.loading.set(false);
    this.error.set(null);
    this.active.set(null);
    this.opening.set(false);
    this.sending.set(false);
    this.pendingText.set(null);
    this.liveActivities.set([]);
    this.sendError.set(null);
    this.draft.set('');
    this.draftScope.set(WORKSPACE_SCOPE);
    this.view.set('start');
  }

  private syncStartRequest(): void {
    const request = this.assistantContext.startRequest();
    if (request === null || request.seq === this.handledStart) {
      return;
    }
    this.handledStart = request.seq;
    untracked(this.applyStartRequest.bind(this, request));
  }

  private applyStartRequest(request: AssistantStartRequest): void {
    void this.ensureLoaded();
    this.startWith(request.scope, request.draft);
  }

  private async exchange(
    pending: string | null,
    request: AssistantRequest,
    rollback: (() => void) | null,
  ): Promise<boolean> {
    const epoch = this.epoch;
    this.sending.set(true);
    this.sendError.set(null);
    this.pendingText.set(pending);
    this.liveActivities.set([]);
    try {
      this.commit(epoch, await request(this.eventChannel()));
      return true;
    } catch (cause) {
      if (epoch === this.epoch) {
        rollback?.();
        this.sendError.set(toNovelError(cause).detail);
        if (this.active() === null) {
          this.view.set('start');
        }
      }
      return false;
    } finally {
      if (epoch === this.epoch) {
        this.sending.set(false);
        this.pendingText.set(null);
        this.liveActivities.set([]);
      }
    }
  }

  private async decide(request: AssistantRequest, rollback: () => void): Promise<boolean> {
    const epoch = this.epoch;
    this.sendError.set(null);
    try {
      this.commit(epoch, await request(this.eventChannel()));
      return true;
    } catch (cause) {
      if (epoch === this.epoch) {
        rollback();
        this.sendError.set(toNovelError(cause).detail);
      }
      return false;
    }
  }

  private commit(epoch: number, next: AssistantSession): void {
    if (epoch === this.epoch && this.active()?.id === next.id) {
      this.active.set(next);
      this.upsert(summaryOf(next));
    }
  }

  private eventChannel(): Channel<AssistantEvent> {
    return this.ipc.channel<AssistantEvent>(this.onEvent.bind(this));
  }

  private async resync(sessionId: string): Promise<void> {
    const epoch = this.epoch;
    try {
      const next = await this.ipc.invoke<AssistantSession>('assistant_session_get', {
        id: sessionId,
      });
      this.commit(epoch, next);
    } catch {
      return;
    }
  }

  private async sendText(
    text: string,
    onEvent: Channel<AssistantEvent>,
  ): Promise<AssistantSession> {
    const session = this.active() ?? (await this.create());
    return this.ipc.invoke<AssistantSession>('assistant_message_send', {
      sessionId: session.id,
      text,
      onEvent,
    });
  }

  private async acceptAction(
    sessionId: string,
    action: AssistantAction,
  ): Promise<AssistantSession> {
    const next = await this.ipc.invoke<AssistantSession>('assistant_action_accept', {
      sessionId,
      actionId: action.id,
    });
    this.reloadTarget(action);
    return next;
  }

  private reloadTarget(action: AssistantAction): void {
    if (action.kind === 'scripting') {
      void this.scripting.reload(action.projectId);
    } else if (action.kind === 'lookbook') {
      void this.lookbook.reload(action.projectId);
    } else if (action.kind === 'storybook') {
      void this.storybook.reload(action.projectId);
    } else {
      void this.novels.translation.refresh(action.novelId, action.lang);
    }
  }

  private rejectAction(
    sessionId: string,
    action: AssistantAction,
    note: string,
    onEvent: Channel<AssistantEvent>,
  ): Promise<AssistantSession> {
    return this.ipc.invoke<AssistantSession>('assistant_action_reject', {
      sessionId,
      actionId: action.id,
      note,
      onEvent,
    });
  }

  private patchAction(sessionId: string, action: AssistantAction): void {
    const session = this.active();
    if (session?.id === sessionId) {
      this.active.set(sessionWithAction(session, action));
    }
  }

  private onEvent(event: AssistantEvent): void {
    this.liveActivities.update(this.withLabel.bind(this, event.label));
  }

  private withLabel(label: string, labels: string[]): string[] {
    return [...labels, label];
  }

  private async create(): Promise<AssistantSession> {
    const session = await this.ipc.invoke<AssistantSession>('assistant_session_create', {
      scope: this.draftScope(),
    });
    this.active.set(session);
    this.upsert(summaryOf(session));
    return session;
  }

  private async remove(session: AssistantSessionSummary): Promise<void> {
    try {
      await this.ipc.invoke('assistant_session_delete', { id: session.id });
    } catch (cause) {
      throw new Error(
        this.languageService.translate('assistant.error.delete', {
          detail: toNovelError(cause).detail,
        }),
      );
    }
    this.items.set(this.items().filter((item) => item.id !== session.id));
    if (this.active()?.id === session.id) {
      this.active.set(null);
      this.view.set(this.items().length > 0 ? 'sessions' : 'start');
    }
    this.toasts.show(
      this.languageService.translate('assistant.toast.deleted', { title: session.title }),
    );
  }

  private upsert(summary: AssistantSessionSummary): void {
    const rest = this.items().filter((item) => item.id !== summary.id);
    this.items.set([summary, ...rest]);
  }

  private buildSessions(): AssistantSessionSummary[] {
    return [...this.items()].sort(compareRecentFirst);
  }

  private buildRecent(): AssistantSessionSummary[] {
    return this.sessions().slice(0, RECENT_SESSIONS);
  }

  private syncWorkspace(): void {
    const path = this.workspace.current()?.path ?? null;
    untracked(this.applyWorkspace.bind(this, path));
  }

  private applyWorkspace(path: string | null): void {
    if (path === this.workspacePath) {
      return;
    }
    const known = this.workspacePath !== undefined;
    this.workspacePath = path;
    if (!known) {
      return;
    }
    this.reset();
    if (path !== null) {
      void this.load();
    }
  }
}
