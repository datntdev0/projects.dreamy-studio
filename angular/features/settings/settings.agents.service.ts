import { inject, Injectable } from '@angular/core';
import { IntegrationContextService } from '@services/integration-context.service';
import { IntegrationStoreService } from '@services/integration-store.service';
import { AgentCapability, AgentCliView, isInstalled } from '@services/models/integration.models';
import {
  AgentFeature,
  AgentFeatureSettings,
  AgentInstall,
} from '@services/models/integration.models';
import {
  AgentInstallProgress,
  AgentProbe,
  AgentProvider,
} from '@services/models/integration.models';
import { AgentView, uncheckedAgentProvider } from '@services/models/integration.models';
import { ipcErrorMessage } from '@shared/desktop/desktop-ipc-error';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { patchById, updateById } from '@shared/utils/collection';
import { delay, localeTimeOf } from '@shared/utils/time';

const SIGN_IN_POLL_MS = 3000;
const SIGN_IN_POLL_LIMIT = 100;

function mergeInstall(change: Partial<AgentInstall>, provider: AgentProvider): AgentProvider {
  return { ...provider, install: { ...provider.install, ...change } };
}

@Injectable({ providedIn: 'root' })
export class AgentsService {
  private readonly store = inject(IntegrationStoreService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly context = inject(IntegrationContextService);

  readonly providers = this.context.agentProviders;
  readonly features = this.context.agentFeatures;

  async load(): Promise<void> {
    try {
      this.apply(await this.store.agentGet());
    } catch {
      this.toasts.show(this.languageService.translate('settings.agents.loadFailed'), 'danger');
    }
  }

  async check(id: string): Promise<void> {
    const provider = this.find(id);
    if (!provider || provider.status === 'checking') {
      return;
    }
    await this.probeProvider(provider);
  }

  async refreshUsage(): Promise<void> {
    const targets = this.providers().filter(
      (provider) => isInstalled(provider) && !provider.usageLoading,
    );
    await Promise.all(targets.map((provider) => this.loadUsage(provider.id)));
  }

  async install(id: string): Promise<void> {
    const provider = this.find(id);
    if (!provider || provider.install.state === 'downloading') {
      return;
    }
    this.patchInstall(id, { state: 'downloading', receivedBytes: 0, error: '' });
    try {
      const install = await this.store.agentInstall(id, this.onInstallProgress.bind(this, id));
      this.patchInstall(id, install);
    } catch (error) {
      this.patchInstall(id, { state: 'error', error: this.describe(error) });
      return;
    }
    if (this.find(id)?.install.state === 'installed') {
      await this.check(id);
    }
  }

  async cancelInstall(id: string): Promise<void> {
    try {
      await this.store.agentInstallCancel(id);
    } catch (error) {
      this.fail(error);
    }
  }

  async setFeature(id: AgentCapability, change: Partial<AgentFeatureSettings>): Promise<void> {
    const previous = this.features();
    const current = previous.find((feature) => feature.id === id);
    if (!current) {
      return;
    }
    const next: AgentFeature = { ...current, ...change };
    this.features.set(previous.map((feature) => (feature.id === id ? next : feature)));
    const config: AgentFeatureSettings = {
      provider: next.provider,
      model: next.model,
      effort: next.effort,
      args: next.args,
    };
    try {
      await this.store.agentFeatureSave(id, config);
    } catch {
      this.features.set(previous);
      this.toasts.show(this.languageService.translate('settings.general.saveFailed'), 'danger');
    }
  }

  async login(id: string): Promise<void> {
    const provider = this.find(id);
    if (!provider || provider.signing) {
      return;
    }
    try {
      await this.store.agentLogin(id);
    } catch (error) {
      this.fail(error);
      return;
    }
    if (provider.canDetectLogin) {
      this.patch(id, { signing: true, signedIn: false, status: 'none', error: '' });
      await this.awaitSignIn(id);
    }
  }

  async logout(id: string): Promise<void> {
    const provider = this.find(id);
    if (!provider) {
      return;
    }
    this.patch(id, { signing: false });
    try {
      await this.store.agentLogout(id);
    } catch (error) {
      this.fail(error);
    }
    await this.check(id);
  }

  private find(id: string): AgentProvider | undefined {
    return this.providers().find((provider) => provider.id === id);
  }

  private apply(view: AgentView): void {
    this.providers.set(view.providers.map(this.toProvider.bind(this)));
    this.features.set(view.features);
  }

  private toProvider(view: AgentCliView): AgentProvider {
    const { probe, ...rest } = view;
    const provider = uncheckedAgentProvider(rest);
    return probe ? { ...provider, ...this.fromProbe(probe) } : provider;
  }

  private patch(id: string, change: Partial<AgentProvider>): void {
    this.providers.update((list) => patchById(list, id, change));
  }

  private patchInstall(id: string, change: Partial<AgentInstall>): void {
    this.providers.update((list) => updateById(list, id, mergeInstall.bind(null, change)));
  }

  private async loadUsage(id: string): Promise<void> {
    this.patch(id, { usageLoading: true, usageError: '' });
    try {
      const usage = await this.store.agentUsage(id);
      this.patch(id, { usage: usage ?? null, usageLoading: false });
    } catch (error) {
      this.patch(id, { usageLoading: false, usageError: this.describe(error) });
    }
  }

  private onInstallProgress(id: string, progress: AgentInstallProgress): void {
    if (this.find(id)?.install.state === 'downloading') {
      this.patchInstall(id, progress);
    }
  }

  private async probeProvider(provider: AgentProvider): Promise<void> {
    this.patch(provider.id, { status: 'checking', error: '' });
    try {
      const probe = await this.store.agentProbe(provider.id);
      this.patch(provider.id, this.fromProbe(probe));
    } catch (error) {
      this.patch(provider.id, { status: 'error', error: this.describe(error) });
    }
  }

  private fromProbe(probe: AgentProbe): Partial<AgentProvider> {
    return {
      version: probe.version,
      signedIn: probe.ok ? probe.signedIn : null,
      account: probe.account,
      status: probe.ok ? 'ok' : 'error',
      error: probe.error,
      latencyMs: probe.latencyMs,
      checkedAt: localeTimeOf(probe.checkedAtMs, this.languageService.locale()),
    };
  }

  private async awaitSignIn(id: string): Promise<void> {
    for (let attempt = 0; attempt < SIGN_IN_POLL_LIMIT; attempt++) {
      await delay(SIGN_IN_POLL_MS);
      const provider = this.find(id);
      if (!provider?.signing) {
        return;
      }
      if (await this.pollSignedIn(provider)) {
        return;
      }
    }
    this.patch(id, { signing: false });
  }

  private async pollSignedIn(provider: AgentProvider): Promise<boolean> {
    try {
      const probe = await this.store.agentProbe(provider.id);
      if (!probe.ok || probe.signedIn !== true) {
        return false;
      }
      this.patch(provider.id, { ...this.fromProbe(probe), signing: false });
      return true;
    } catch {
      return false;
    }
  }

  private fail(error: unknown): void {
    this.toasts.show(this.describe(error), 'danger');
  }

  private describe(error: unknown): string {
    return ipcErrorMessage(error) ?? this.languageService.translate('settings.agents.unknownError');
  }
}
