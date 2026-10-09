import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { BackendCloudAccount, CloudCacheStatus } from './models/integration.models';
import {
  AgentCapability,
  AgentFeatureSettings,
  CloudCheckResult,
} from './models/integration.models';
import {
  AgentInstall,
  AgentInstallProgress,
  AgentProbe,
  AgentUsage,
} from './models/integration.models';
import { AgentView, CloudVoice } from './models/integration.models';

@Injectable({ providedIn: 'root' })
export class IntegrationStoreService {
  private readonly ipc = inject(DesktopIpcService);

  agentGet(): Promise<AgentView> {
    return this.ipc.invoke<AgentView>('agent_get');
  }

  agentProbe(id: string): Promise<AgentProbe> {
    return this.ipc.invoke<AgentProbe>('agent_probe', { id });
  }

  agentUsage(id: string): Promise<AgentUsage | null> {
    return this.ipc.invoke<AgentUsage | null>('agent_usage', { id });
  }

  agentInstall(
    id: string,
    onProgress: (progress: AgentInstallProgress) => void,
  ): Promise<AgentInstall> {
    const channel = this.ipc.channel<AgentInstallProgress>(onProgress);
    return this.ipc.invoke<AgentInstall>('agent_install', { id, channel });
  }

  agentInstallCancel(id: string): Promise<void> {
    return this.ipc.invoke<void>('agent_install_cancel', { id });
  }

  agentFeatureSave(feature: AgentCapability, config: AgentFeatureSettings): Promise<AgentView> {
    return this.ipc.invoke<AgentView>('agent_feature_save', { feature, config });
  }

  agentLogin(id: string): Promise<void> {
    return this.ipc.invoke<void>('agent_login', { id });
  }

  agentLogout(id: string): Promise<void> {
    return this.ipc.invoke<void>('agent_logout', { id });
  }

  cloudAccountList(): Promise<BackendCloudAccount[] | undefined> {
    return this.ipc.invoke<BackendCloudAccount[] | undefined>('cloud_account_list');
  }

  cloudAccountKeySet(id: string, key: string): Promise<unknown> {
    return this.ipc.invoke<unknown>('cloud_account_key_set', { id, key });
  }

  cloudAccountKeyRemove(id: string): Promise<unknown> {
    return this.ipc.invoke<unknown>('cloud_account_key_remove', { id });
  }

  cloudAccountCheck(id: string): Promise<CloudCheckResult | undefined> {
    return this.ipc.invoke<CloudCheckResult | undefined>('cloud_account_check', { id });
  }

  async cloudVoiceSearch(id: string, query: string): Promise<CloudVoice[]> {
    return (
      (await this.ipc.invoke<CloudVoice[] | undefined>('cloud_voice_search', { id, query })) ?? []
    );
  }

  cloudCacheStatus(): Promise<CloudCacheStatus> {
    return this.ipc.invoke<CloudCacheStatus>('cloud_cache_status');
  }

  cloudCacheClear(): Promise<CloudCacheStatus> {
    return this.ipc.invoke<CloudCacheStatus>('cloud_cache_clear');
  }

  cloudCacheOpen(): Promise<void> {
    return this.ipc.invoke<void>('cloud_cache_open');
  }
}
