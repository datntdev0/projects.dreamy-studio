import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CurrentWorkspace, LoadError, LoadEvent } from '@services/models/workspace.models';
import { LoadOutcome, LoadStepId, toLoadError } from '@services/models/workspace.models';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { WorkspaceStoreService } from '@services/workspace-store.service';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { Translatable } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { delay } from '@shared/utils/time';

import { WorkspaceDialogsService } from './workspace.dialogs.service';
import { LoadOrigin, LoadRequest, LoadState } from './workspace.models';
import { applyLoadEvent, initialLoadState, loadErrorMessage } from './workspace.rules';
import { markLoadFailed } from './workspace.rules';

const FAILURE_HOLD_MS = 1200;

@Injectable({ providedIn: 'root' })
export class WorkspaceService {
  private readonly ipc = inject(DesktopIpcService);
  private readonly router = inject(Router);
  private readonly languageService = inject(LanguageService);
  private readonly context = inject(WorkspaceContextService);
  private readonly store = inject(WorkspaceStoreService);
  private readonly switcher = inject(WorkspaceDialogsService);
  private previous: CurrentWorkspace | null = null;
  private origin: LoadOrigin = 'splash';
  private lastRequest: LoadRequest | null = null;

  readonly state = signal<LoadState | null>(null);
  readonly notice = signal<string | null>(null);
  readonly run = signal(0);

  async isOpenPath(path: string): Promise<boolean> {
    try {
      return await this.store.isCurrent(path);
    } catch {
      return false;
    }
  }

  async switchTo(request: LoadRequest): Promise<void> {
    this.switcher.closeSwitchDialog();
    this.switcher.switchNotice.set(null);
    this.previous = this.context.current();
    await this.start({ ...request, origin: 'switch' });
  }

  async retry(): Promise<void> {
    if (this.lastRequest) {
      await this.start(this.lastRequest);
    }
  }

  dismiss(): void {
    this.nextRun();
    this.clearState();
  }

  async start(request: LoadRequest): Promise<void> {
    if (request.origin !== 'switch' && (await this.isOpenPath(request.path))) {
      await this.enterHome();
      return;
    }
    this.lastRequest = request;
    const token = this.nextRun();
    this.origin = request.origin ?? 'splash';
    this.notice.set(null);
    this.state.set(initialLoadState(request.path, this.origin));
    if (this.isCurrent(token)) {
      await this.load(token, request);
    }
  }

  async cancel(): Promise<void> {
    this.nextRun();
    const origin = this.origin;
    try {
      const outcome = await this.store.cancel();
      if (outcome.result === 'already_entered') {
        await this.enterAfterCancel(origin);
        return;
      }
    } catch {
      this.clearState();
      return;
    }
    this.clearState();
  }

  private describeLoadError(error: LoadError): string {
    const message = this.loadErrorMessage(error);
    return this.languageService.translate(message.key, message.params);
  }

  private loadErrorMessage(error: LoadError): Translatable {
    return loadErrorMessage(error, this.languageService.translate.bind(this.languageService));
  }

  private nextRun(): number {
    const token = this.run() + 1;
    this.run.set(token);
    return token;
  }

  private isCurrent(token: number): boolean {
    return this.run() === token;
  }

  private eventHandler(token: number): (event: LoadEvent) => void {
    return (event) => this.receive(token, event);
  }

  private receive(token: number, event: LoadEvent): void {
    if (this.isCurrent(token)) {
      this.state.update((state) => this.reduce(state, event));
    }
  }

  private reduce(state: LoadState | null, event: LoadEvent): LoadState | null {
    return state ? applyLoadEvent(state, event) : state;
  }

  private async load(token: number, request: LoadRequest): Promise<void> {
    const channel = this.ipc.channel<LoadEvent>(this.eventHandler(token));
    let outcome: LoadOutcome;
    try {
      outcome = await this.store.load(request.path, channel, request.relocateFrom);
    } catch (cause) {
      await this.fail(token, cause, 'folder');
      return;
    }
    await this.afterLoad(token, outcome);
  }

  private async afterLoad(token: number, outcome: LoadOutcome): Promise<void> {
    if (!this.isCurrent(token)) {
      await this.discardStale(outcome);
      return;
    }
    if (outcome.result === 'ready') {
      await this.enter(token);
      return;
    }
    this.clearState();
  }

  private async discardStale(outcome: LoadOutcome): Promise<void> {
    if (outcome.result !== 'ready' || this.state() !== null) {
      return;
    }
    try {
      await this.store.cancel();
    } catch {
      return;
    }
  }

  private async enter(token: number): Promise<void> {
    let entered: boolean;
    try {
      const outcome = await this.context.enter();
      entered = outcome.result === 'entered';
    } catch (cause) {
      await this.fail(token, cause, 'folder');
      return;
    }
    if (!this.isCurrent(token)) {
      return;
    }
    if (entered) {
      await this.goHome();
      return;
    }
    this.clearState();
  }

  private async enterAfterCancel(origin: LoadOrigin): Promise<void> {
    if (origin === 'switch') {
      await this.enterAfterSwitchCancel();
      return;
    }
    await this.enterHome();
  }

  private async enterHome(): Promise<void> {
    const current = await this.context.restore();
    if (current) {
      await this.goHome();
      return;
    }
    this.clearState();
  }

  private async enterAfterSwitchCancel(): Promise<void> {
    let current: CurrentWorkspace | null;
    try {
      current = await this.context.restore();
    } catch {
      this.clearState();
      return;
    }
    if (current && current.path !== this.previous?.path) {
      await this.goHome();
      return;
    }
    this.clearState();
  }

  private async fail(token: number, cause: unknown, fallbackStep: LoadStepId): Promise<void> {
    if (!this.isCurrent(token)) {
      return;
    }
    const error = toLoadError(cause, fallbackStep);
    this.state.update((state) => this.markFailed(state, error.step));
    if (this.origin === 'splash') {
      const message = this.loadErrorMessage(error);
      this.state.update((state) => (state ? { ...state, error: message } : state));
      return;
    }
    await delay(FAILURE_HOLD_MS);
    if (this.isCurrent(token)) {
      this.publishFailure(this.describeLoadError(error));
      this.clearState();
    }
  }

  private publishFailure(message: string): void {
    if (this.origin === 'switch') {
      this.switcher.switchNotice.set(message);
      return;
    }
    this.notice.set(message);
  }

  private markFailed(state: LoadState | null, step: LoadStepId): LoadState | null {
    return state ? markLoadFailed(state, step) : state;
  }

  private async goHome(): Promise<void> {
    await this.router.navigateByUrl('/home');
    this.state.set(null);
  }

  private clearState(): void {
    this.state.set(null);
  }
}
