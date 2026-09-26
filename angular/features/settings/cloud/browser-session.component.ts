import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit } from '@angular/core';
import { Badge, BadgeTone } from '@components/badge';
import { Icon } from '@components/icon';
import { BrowserRuntime, BrowserSessionView } from '@services/models/integration.models';
import { CloudServiceKind } from '@services/models/integration.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { formatBytes } from '@shared/utils/format';

import { hasSession, isRuntimeReady, relativeTime, sessionMode } from '../settings.browser.rules';
import { sessionStatusKey, sessionTone } from '../settings.browser.rules';
import { BrowserSessionService } from '../settings.browser.service';
import { downloadPercent } from '../settings.rules';

const SERVICE_KEYS: Record<CloudServiceKind, LanguageKey> = {
  speech: 'settings.cloud.browser.service.speech',
  image: 'settings.cloud.browser.service.image',
};

export interface BrowserSessionMessage {
  key: LanguageKey;
  tone: 'ok' | 'warn' | 'mute';
  params?: LanguageParams;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-cloud-browser-session',
  imports: [Badge, Icon, CoreModule],
  templateUrl: './browser-session.component.html',
  host: { 'data-testid': 'settings-cloud-browser-session' },
})
export class SettingsCloudBrowserSession implements OnInit {
  private readonly browser = inject(BrowserSessionService);
  private readonly languageService = inject(LanguageService);

  readonly kind = input.required<CloudServiceKind>();
  readonly visible = computed(this.buildVisible.bind(this));

  ngOnInit(): void {
    void this.browser.load();
  }

  services(view: BrowserSessionView): string {
    return view.services
      .map((kind) => this.languageService.translate(SERVICE_KEYS[kind]))
      .join(' · ');
  }

  ready(view: BrowserSessionView): boolean {
    return isRuntimeReady(view);
  }

  hasSession(view: BrowserSessionView): boolean {
    return hasSession(view);
  }

  isBusy(view: BrowserSessionView): boolean {
    return this.browser.busy().includes(view.id) || view.status === 'checking';
  }

  isAwaiting(view: BrowserSessionView): boolean {
    return this.browser.awaitingSignIn().includes(view.id) && view.status !== 'signedIn';
  }

  tone(view: BrowserSessionView): BadgeTone {
    return sessionTone(view);
  }

  statusKey(view: BrowserSessionView): LanguageKey {
    return sessionStatusKey(view);
  }

  mode(view: BrowserSessionView): string {
    return sessionMode(view);
  }

  checkedAgo(view: BrowserSessionView): string {
    return view.checkedAt === null
      ? ''
      : relativeTime(view.checkedAt, Date.now(), this.languageService.locale());
  }

  message(view: BrowserSessionView): BrowserSessionMessage {
    if (view.status === 'checking') {
      return { key: 'settings.cloud.browser.msg.checking', tone: 'mute' };
    }
    if (this.isAwaiting(view)) {
      return { key: 'settings.cloud.browser.msg.awaiting', tone: 'mute' };
    }
    const messages: Record<string, BrowserSessionMessage> = {
      none: { key: 'settings.cloud.browser.msg.connect', tone: 'mute' },
      signedIn: { key: 'settings.cloud.browser.msg.signedIn', tone: 'ok' },
      signedOut: { key: 'settings.cloud.browser.msg.signedOut', tone: 'warn' },
      error: { key: 'settings.cloud.browser.msg.failed', tone: 'warn' },
    };
    return messages[view.status];
  }

  installPercent(runtime: BrowserRuntime): number {
    return downloadPercent(runtime);
  }

  installProgress(runtime: BrowserRuntime): LanguageParams {
    return {
      received: formatBytes(runtime.receivedBytes),
      total: formatBytes(runtime.totalBytes),
      percent: downloadPercent(runtime),
    };
  }

  install(view: BrowserSessionView): void {
    void this.browser.install(view.id);
  }

  cancelInstall(view: BrowserSessionView): void {
    void this.browser.cancelInstall(view.id);
  }

  connect(view: BrowserSessionView): void {
    void this.browser.connect(view.id);
  }

  check(view: BrowserSessionView): void {
    void this.browser.check(view.id);
  }

  openWindow(view: BrowserSessionView): void {
    void this.browser.openWindow(view.id);
  }

  disconnect(view: BrowserSessionView): void {
    void this.browser.disconnect(view.id);
  }

  onShowWindow(view: BrowserSessionView, event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      void this.browser.setShowWindow(view.id, target.checked);
    }
  }

  private buildVisible(): BrowserSessionView[] {
    const kind = this.kind();
    return this.browser.sessions().filter((view) => view.services.includes(kind));
  }
}
