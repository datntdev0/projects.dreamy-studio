import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { signal } from '@angular/core';
import { Badge, BadgeTone } from '@components/badge';
import { Icon } from '@components/icon';
import { TabOption, Tabs } from '@components/tabs';
import { CLOUD_SERVICE_KINDS, CloudAccount } from '@services/models/integration.models';
import { AgentProvider, CloudServiceKind, isInstalled } from '@services/models/integration.models';
import { KeyStoreView } from '@services/models/settings.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { toggleValue, withoutValue, withValueLast } from '@shared/utils/collection';
import { formatBytes } from '@shared/utils/format';

import { agentMessage, agentMode, AgentsMessage } from '../settings.agents.rules';
import { agentStatusKey, agentStatusTone } from '../settings.agents.rules';
import { AgentsService } from '../settings.agents.service';
import { CLOUD_DISABLED_ACCOUNTS, CLOUD_NOTE_KEYS } from '../settings.cloud.rules';
import { DEFAULT_IMAGE_AGENT } from '../settings.cloud.rules';
import { CloudService } from '../settings.cloud.service';
import { SettingsDialogsService } from '../settings.dialogs.service';
import { SettingsService } from '../settings.service';

export interface CloudMessage {
  key: LanguageKey;
  tone: 'ok' | 'warn' | 'mute';
  params?: Record<string, string | number>;
}

const TAB_LABEL_KEYS: Record<CloudServiceKind, LanguageKey> = {
  speech: 'settings.cloud.speech',
  image: 'settings.cloud.image',
};

const TAB_ICONS: Record<CloudServiceKind, string> = {
  speech: 'voice',
  image: 'image',
};

const STATUS_TONES: Record<string, BadgeTone> = {
  none: 'default',
  checking: 'running',
  ok: 'success',
  error: 'danger',
};

const STATUS_KEYS: Record<string, LanguageKey> = {
  none: 'settings.cloud.status.notChecked',
  checking: 'settings.cloud.status.checking',
  ok: 'settings.cloud.status.connected',
  error: 'common.error',
};

const KEYLESS_TONES: Record<string, BadgeTone> = {
  none: 'info',
  checking: 'running',
  ok: 'success',
  error: 'danger',
};

const KEYLESS_STATUS_KEYS: Record<string, LanguageKey> = {
  none: 'settings.cloud.status.noKey',
  checking: 'settings.cloud.status.checking',
  ok: 'settings.cloud.status.available',
  error: 'common.error',
};

function keyedMessage(account: CloudAccount): CloudMessage {
  if (!account.connected) {
    return { key: 'settings.cloud.msg.enterKey', tone: 'mute' };
  }
  const messages: Record<string, CloudMessage> = {
    none: { key: 'settings.cloud.msg.unchecked', tone: 'mute' },
    checking: { key: 'settings.cloud.msg.checking', tone: 'mute' },
    ok: { key: 'settings.cloud.msg.ok', tone: 'ok', params: { time: account.checkedAt } },
    error: { key: 'settings.cloud.msg.failed', tone: 'warn' },
  };
  return messages[account.status];
}

function keylessMessage(account: CloudAccount): CloudMessage {
  const messages: Record<string, CloudMessage> = {
    none: { key: 'settings.cloud.msg.keyless.ready', tone: 'mute' },
    checking: { key: 'settings.cloud.msg.keyless.checking', tone: 'mute' },
    ok: { key: 'settings.cloud.msg.keyless.ok', tone: 'ok', params: { time: account.checkedAt } },
    error: { key: 'settings.cloud.msg.failed', tone: 'warn' },
  };
  return messages[account.status];
}

function keyStoreNote(store: KeyStoreView): LanguageKey {
  if (!store.secure) {
    return 'settings.cloud.note.file';
  }
  return store.portable ? 'settings.cloud.note.portable' : 'settings.cloud.note';
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-cloud-panel',
  imports: [Badge, Icon, CoreModule, Tabs],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'settings-cloud-panel' },
})
export class SettingsCloudPanel implements OnInit {
  private readonly agents = inject(AgentsService);
  private readonly cloud = inject(CloudService);
  private readonly dialogs = inject(SettingsDialogsService);
  private readonly languageService = inject(LanguageService);
  private readonly settings = inject(SettingsService);

  readonly tab = signal<CloudServiceKind>('speech');
  readonly tabOptions = computed(this.buildTabOptions.bind(this));
  readonly visible = computed(this.buildVisible.bind(this));
  readonly drafts = signal<Record<string, string>>({});
  readonly revealed = signal<string[]>([]);
  readonly replacing = signal<string[]>([]);
  readonly cache = this.cloud.cache;
  readonly clearingCache = this.cloud.clearingCache;
  readonly cacheUsage = computed(this.buildCacheUsage.bind(this));
  readonly canClearCache = computed(this.buildCanClearCache.bind(this));
  readonly storageNote = computed(this.buildStorageNote.bind(this));
  readonly imageAgent = computed(this.buildImageAgent.bind(this));

  ngOnInit(): void {
    void this.cloud.loadCache();
  }

  openCache(): void {
    void this.cloud.openCache();
  }

  clearCache(): void {
    void this.cloud.clearCache();
  }

  onTab(value: string): void {
    this.tab.set(CLOUD_SERVICE_KINDS.find((kind) => kind === value) ?? 'speech');
  }

  draft(account: CloudAccount): string {
    return this.drafts()[account.id] ?? '';
  }

  canSave(account: CloudAccount): boolean {
    return this.draft(account).trim() !== '';
  }

  isEntering(account: CloudAccount): boolean {
    return !account.connected || this.replacing().includes(account.id);
  }

  isRevealed(account: CloudAccount): boolean {
    return this.revealed().includes(account.id);
  }

  isReplacing(account: CloudAccount): boolean {
    return this.replacing().includes(account.id);
  }

  onDraft(account: CloudAccount, value: string): void {
    this.drafts.update((drafts) => ({ ...drafts, [account.id]: value }));
  }

  toggleReveal(account: CloudAccount): void {
    this.revealed.update((ids) => toggleValue(ids, account.id));
  }

  startReplace(account: CloudAccount): void {
    this.replacing.update((ids) => withValueLast(ids, account.id));
  }

  cancelReplace(account: CloudAccount): void {
    this.onDraft(account, '');
    this.replacing.update((ids) => withoutValue(ids, account.id));
  }

  async save(account: CloudAccount): Promise<void> {
    if (!this.canSave(account)) {
      return;
    }
    if (await this.cloud.saveKey(account.id, this.draft(account))) {
      this.cancelReplace(account);
    }
  }

  remove(account: CloudAccount): void {
    void this.cloud.removeKey(account.id);
  }

  check(account: CloudAccount): void {
    void this.cloud.check(account.id);
  }

  canCheck(account: CloudAccount): boolean {
    return account.connected && account.status !== 'checking';
  }

  isShared(account: CloudAccount): boolean {
    return account.services.length > 1;
  }

  noteKey(kind: CloudServiceKind, account: CloudAccount): LanguageKey | null {
    return CLOUD_NOTE_KEYS[kind][account.id] ?? null;
  }

  mode(account: CloudAccount): string {
    if (!account.connected) {
      return 'is-login';
    }
    const modes: Record<string, string> = { ok: 'is-ready', error: 'is-error' };
    return modes[account.status] ?? '';
  }

  isKeyless(account: CloudAccount): boolean {
    return !account.requiresKey;
  }

  statusTone(account: CloudAccount): BadgeTone {
    if (this.isKeyless(account)) {
      return KEYLESS_TONES[account.status];
    }
    return account.connected ? STATUS_TONES[account.status] : 'warning';
  }

  statusKey(account: CloudAccount): LanguageKey {
    if (this.isKeyless(account)) {
      return KEYLESS_STATUS_KEYS[account.status];
    }
    return account.connected ? STATUS_KEYS[account.status] : 'common.notConnected';
  }

  message(account: CloudAccount): CloudMessage {
    return this.isKeyless(account) ? keylessMessage(account) : keyedMessage(account);
  }

  isDisabled(account: CloudAccount): boolean {
    return CLOUD_DISABLED_ACCOUNTS[this.tab()].includes(account.id);
  }

  agentTone(provider: AgentProvider): BadgeTone {
    return agentStatusTone(provider);
  }

  agentKey(provider: AgentProvider): LanguageKey {
    return agentStatusKey(provider);
  }

  agentMessage(provider: AgentProvider): AgentsMessage {
    return agentMessage(provider);
  }

  agentMode(provider: AgentProvider): string {
    return agentMode(provider);
  }

  canCheckAgent(provider: AgentProvider): boolean {
    return isInstalled(provider) && provider.status !== 'checking';
  }

  checkAgent(provider: AgentProvider): void {
    void this.agents.check(provider.id);
  }

  openAgents(): void {
    this.dialogs.selectSection('agents');
  }

  private buildCacheUsage(): Record<string, string | number> | null {
    const cache = this.cache();
    if (!cache) {
      return null;
    }
    return {
      entries: cache.entries,
      used: formatBytes(cache.bytes),
      limit: formatBytes(cache.limitBytes),
    };
  }

  private buildStorageNote(): LanguageKey {
    return keyStoreNote(this.settings.keyStore());
  }

  private buildImageAgent(): AgentProvider | null {
    return this.agents.providers().find((provider) => provider.id === DEFAULT_IMAGE_AGENT) ?? null;
  }

  private buildCanClearCache(): boolean {
    return (this.cache()?.entries ?? 0) > 0 && !this.clearingCache();
  }

  private buildVisible(): CloudAccount[] {
    const kind = this.tab();
    return this.cloud.accounts().filter((account) => account.services.includes(kind));
  }

  private buildTabOptions(): TabOption[] {
    return CLOUD_SERVICE_KINDS.map(this.toTabOption.bind(this));
  }

  private toTabOption(kind: CloudServiceKind): TabOption {
    return {
      value: kind,
      label: this.languageService.translate(TAB_LABEL_KEYS[kind]),
      icon: TAB_ICONS[kind],
    };
  }
}
