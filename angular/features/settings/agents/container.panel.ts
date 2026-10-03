import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { signal } from '@angular/core';
import { Badge, BadgeTone } from '@components/badge';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { TabOption, Tabs } from '@components/tabs';
import { DownloadState } from '@services/models/backend.models';
import { AgentCapability, AgentEffort, isInstalled } from '@services/models/integration.models';
import { AgentFeature, AgentInstall, AgentProvider } from '@services/models/integration.models';
import { AgentUsageWindow, AgentUsageWindowId } from '@services/models/integration.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey, LanguageParams } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { formatBytes } from '@shared/utils/format';

import { AgentsService } from '../settings.agents.service';
import { downloadPercent } from '../settings.rules';

type AgentsTab = 'cli' | 'features';

const AGENTS_TABS: AgentsTab[] = ['cli', 'features'];

const FEATURE_NAME_KEYS: Record<AgentCapability, LanguageKey> = {
  translation: 'common.translationFeature',
  knowledge: 'settings.agents.feature.knowledge',
  assistant: 'settings.agents.feature.assistant',
  workflow: 'settings.agents.feature.workflow',
  verifier: 'settings.agents.feature.verifier',
};

const FEATURE_HINT_KEYS: Record<AgentCapability, LanguageKey> = {
  translation: 'settings.agents.feature.translation.hint',
  knowledge: 'settings.agents.feature.knowledge.hint',
  assistant: 'settings.agents.feature.assistant.hint',
  workflow: 'settings.agents.feature.workflow.hint',
  verifier: 'settings.agents.feature.verifier.hint',
};

export interface EffortOption {
  value: AgentEffort | '';
  key: LanguageKey;
}

const EFFORT_OPTIONS: EffortOption[] = [
  { value: '', key: 'common.default' },
  { value: 'low', key: 'settings.agents.feature.effort.low' },
  { value: 'medium', key: 'settings.agents.feature.effort.medium' },
  { value: 'high', key: 'settings.agents.feature.effort.high' },
];

const INSTALL_STATUS: Record<Exclude<DownloadState, 'installed'>, [BadgeTone, LanguageKey]> = {
  none: ['default', 'common.notInstalled'],
  downloading: ['running', 'common.downloading'],
  error: ['danger', 'settings.agents.status.installFailed'],
};

function toEffort(value: string): AgentEffort | null {
  const option = EFFORT_OPTIONS.find((item) => item.value === value);
  return option && option.value !== '' ? option.value : null;
}

const USAGE_WINDOW_KEYS: Record<AgentUsageWindowId, LanguageKey> = {
  session: 'settings.agents.usage.session',
  weekly: 'settings.agents.usage.weekly',
};

const USAGE_WARNING_PERCENT = 75;
const USAGE_DANGER_PERCENT = 90;

const RESET_FORMAT: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
};

export type UsageTone = 'ok' | 'warning' | 'danger';

export interface AgentsMessage {
  key: LanguageKey;
  tone: 'ok' | 'warn' | 'mute';
  params?: Record<string, string | number>;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-agents-panel',
  imports: [Badge, Icon, Picker, CoreModule, Tabs],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'settings-agents-panel' },
})
export class SettingsAgentsPanel implements OnInit {
  private readonly agents = inject(AgentsService);
  private readonly languageService = inject(LanguageService);

  readonly providers = this.agents.providers;
  readonly features = this.agents.features;
  readonly tab = signal<AgentsTab>('cli');
  readonly tabOptions = computed(this.buildTabOptions.bind(this));
  readonly providerOptions = computed(this.buildProviderOptions.bind(this));
  readonly effortOptions = computed(this.buildEffortOptions.bind(this));

  ngOnInit(): void {
    void this.agents.refreshUsage();
  }

  onTab(value: string): void {
    const tab = AGENTS_TABS.find((item) => item === value) ?? 'cli';
    this.tab.set(tab);
    if (tab === 'cli') {
      void this.agents.refreshUsage();
    }
  }

  usageWindowKey(window: AgentUsageWindow): LanguageKey {
    return USAGE_WINDOW_KEYS[window.window];
  }

  usagePercent(window: AgentUsageWindow): number | null {
    return window.usedPercent === null
      ? null
      : Math.min(100, Math.max(0, Math.round(window.usedPercent)));
  }

  usageTone(window: AgentUsageWindow): UsageTone {
    const percent = this.usagePercent(window) ?? 0;
    if (percent >= USAGE_DANGER_PERCENT) {
      return 'danger';
    }
    return percent >= USAGE_WARNING_PERCENT ? 'warning' : 'ok';
  }

  usageGroup(window: AgentUsageWindow): string {
    return window.group ?? '';
  }

  usageReset(window: AgentUsageWindow): string {
    const date = window.resetsAt === null ? window.resetsNote : this.resetDate(window.resetsAt);
    return date ? this.languageService.translate('settings.agents.usage.resets', { date }) : '';
  }

  private resetDate(resetsAt: string): string {
    return new Intl.DateTimeFormat(this.languageService.locale(), RESET_FORMAT).format(
      new Date(resetsAt),
    );
  }

  usageChecked(provider: AgentProvider): string {
    const checkedAtMs = provider.usage?.checkedAtMs ?? 0;
    return checkedAtMs > 0
      ? new Date(checkedAtMs).toLocaleTimeString(this.languageService.locale())
      : '';
  }

  installed(provider: AgentProvider): boolean {
    return isInstalled(provider);
  }

  statusTone(provider: AgentProvider): BadgeTone {
    const install = this.installStatus(provider);
    if (install) {
      return install[0];
    }
    if (provider.signedIn === false) {
      return 'warning';
    }
    const tones: Record<string, BadgeTone> = {
      none: 'default',
      checking: 'running',
      ok: 'success',
      error: 'danger',
    };
    return tones[provider.status];
  }

  statusKey(provider: AgentProvider): LanguageKey {
    const install = this.installStatus(provider);
    if (install) {
      return install[1];
    }
    if (provider.signedIn === false) {
      return 'settings.agents.status.notSignedIn';
    }
    const keys: Record<string, LanguageKey> = {
      none: 'settings.cloud.status.notChecked',
      checking: 'settings.cloud.status.checking',
      ok: 'common.ready',
      error: 'common.error',
    };
    return keys[provider.status];
  }

  message(provider: AgentProvider): AgentsMessage {
    if (provider.status === 'checking') {
      return { key: 'settings.agents.msg.checking', tone: 'mute' };
    }
    if (provider.signing) {
      return { key: 'settings.agents.msg.waiting', tone: 'mute' };
    }
    if (provider.signedIn === false) {
      return { key: 'settings.agents.msg.needSignIn', tone: 'warn' };
    }
    if (provider.status === 'ok') {
      return {
        key: 'settings.agents.msg.ok',
        tone: 'ok',
        params: { ms: provider.latencyMs, time: provider.checkedAt },
      };
    }
    if (provider.status === 'error') {
      return { key: 'settings.agents.msg.failed', tone: 'warn' };
    }
    return { key: 'settings.agents.msg.unchecked', tone: 'mute' };
  }

  installPercent(install: AgentInstall): number {
    return downloadPercent(install);
  }

  installProgress(install: AgentInstall): LanguageParams {
    return {
      received: formatBytes(install.receivedBytes),
      total: formatBytes(install.totalBytes),
      percent: downloadPercent(install),
    };
  }

  installSize(install: AgentInstall): string {
    return formatBytes(install.totalBytes);
  }

  install(provider: AgentProvider): void {
    void this.agents.install(provider.id);
  }

  cancelInstall(provider: AgentProvider): void {
    void this.agents.cancelInstall(provider.id);
  }

  check(provider: AgentProvider): void {
    void this.agents.check(provider.id);
  }

  login(provider: AgentProvider): void {
    void this.agents.login(provider.id);
  }

  logout(provider: AgentProvider): void {
    void this.agents.logout(provider.id);
  }

  featureNameKey(feature: AgentFeature): LanguageKey {
    return FEATURE_NAME_KEYS[feature.id];
  }

  featureHintKey(feature: AgentFeature): LanguageKey {
    return FEATURE_HINT_KEYS[feature.id];
  }

  providersFor(feature: AgentFeature): AgentProvider[] {
    return this.providers().filter((provider) => provider.caps.includes(feature.id));
  }

  onFeatureProvider(feature: AgentFeature, value: string): void {
    const provider = value || null;
    if (provider !== feature.provider) {
      void this.agents.setFeature(feature.id, { provider, model: '' });
    }
  }

  onFeatureModel(feature: AgentFeature, value: string): void {
    if (value.trim() !== feature.model) {
      void this.agents.setFeature(feature.id, { model: value.trim() });
    }
  }

  onFeatureEffort(feature: AgentFeature, value: string): void {
    const effort = toEffort(value);
    if (effort !== feature.effort) {
      void this.agents.setFeature(feature.id, { effort });
    }
  }

  onFeatureArgs(feature: AgentFeature, value: string): void {
    if (value.trim() !== feature.args) {
      void this.agents.setFeature(feature.id, { args: value.trim() });
    }
  }

  canCheck(provider: AgentProvider): boolean {
    return provider.status !== 'checking';
  }

  private installStatus(provider: AgentProvider): [BadgeTone, LanguageKey] | null {
    const state = provider.install.state;
    return state === 'installed' ? null : INSTALL_STATUS[state];
  }

  private buildProviderOptions(): Partial<Record<AgentCapability, PickerOption[]>> {
    const none = this.languageService.translate('settings.agents.feature.provider.none');
    const options: Partial<Record<AgentCapability, PickerOption[]>> = {};
    for (const feature of this.features()) {
      options[feature.id] = [
        { value: '', label: none },
        ...this.providersFor(feature).map(this.toProviderOption.bind(this)),
      ];
    }
    return options;
  }

  private toProviderOption(provider: AgentProvider): PickerOption {
    return { value: provider.id, label: provider.name };
  }

  private buildEffortOptions(): PickerOption[] {
    return EFFORT_OPTIONS.map(this.toEffortOption.bind(this));
  }

  private toEffortOption(option: EffortOption): PickerOption {
    return { value: option.value, label: this.languageService.translate(option.key) };
  }

  private buildTabOptions(): TabOption[] {
    return [
      {
        value: 'cli',
        label: this.languageService.translate('settings.agents.cli'),
        icon: 'terminal',
      },
      {
        value: 'features',
        label: this.languageService.translate('settings.agents.features'),
        icon: 'spark',
      },
    ];
  }
}
