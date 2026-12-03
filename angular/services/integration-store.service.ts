import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { BackendCloudAccount, BrowserInstallProgress } from './models/integration.models';
import { BrowserSessionView, CloudCacheStatus } from './models/integration.models';
import { CloudCheckResult, LlmCapability, LlmFeatureSettings } from './models/integration.models';
import { LlmInstall, LlmInstallProgress, LlmProbe, LlmUsage } from './models/integration.models';
import { CloudVoice, LlmView } from './models/integration.models';

@Injectable({ providedIn: 'root' })
export class IntegrationStoreService {
  private readonly ipc = inject(DesktopIpcService);

  llmGet(): Promise<LlmView> {
    return this.ipc.invoke<LlmView>('llm_get');
  }

  llmProbe(id: string): Promise<LlmProbe> {
    return this.ipc.invoke<LlmProbe>('llm_probe', { id });
  }

  llmUsage(id: string): Promise<LlmUsage | null> {
    return this.ipc.invoke<LlmUsage | null>('llm_usage', { id });
  }

  llmInstall(id: string, onProgress: (progress: LlmInstallProgress) => void): Promise<LlmInstall> {
    const channel = this.ipc.channel<LlmInstallProgress>(onProgress);
    return this.ipc.invoke<LlmInstall>('llm_install', { id, channel });
  }

  llmInstallCancel(id: string): Promise<void> {
    return this.ipc.invoke<void>('llm_install_cancel', { id });
  }

  llmFeatureSave(feature: LlmCapability, config: LlmFeatureSettings): Promise<LlmView> {
    return this.ipc.invoke<LlmView>('llm_feature_save', { feature, config });
  }

  llmLogin(id: string): Promise<void> {
    return this.ipc.invoke<void>('llm_login', { id });
  }

  llmLogout(id: string): Promise<void> {
    return this.ipc.invoke<void>('llm_logout', { id });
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

  browserSessionList(): Promise<BrowserSessionView[] | undefined> {
    return this.ipc.invoke<BrowserSessionView[] | undefined>('browser_session_list');
  }

  browserSessionInstall(
    id: string,
    onInstallProgress: (progress: BrowserInstallProgress) => void,
  ): Promise<BrowserSessionView> {
    const onProgress = this.ipc.channel<BrowserInstallProgress>(onInstallProgress);
    return this.ipc.invoke<BrowserSessionView>('browser_session_install', { id, onProgress });
  }

  browserSessionInstallCancel(id: string): Promise<void> {
    return this.ipc.invoke<void>('browser_session_install_cancel', { id });
  }

  browserSessionConnect(id: string): Promise<BrowserSessionView> {
    return this.ipc.invoke<BrowserSessionView>('browser_session_connect', { id });
  }

  browserSessionCheck(id: string): Promise<BrowserSessionView> {
    return this.ipc.invoke<BrowserSessionView>('browser_session_check', { id });
  }

  browserSessionOpenWindow(id: string): Promise<void> {
    return this.ipc.invoke<void>('browser_session_open_window', { id });
  }

  browserSessionDisconnect(id: string): Promise<BrowserSessionView> {
    return this.ipc.invoke<BrowserSessionView>('browser_session_disconnect', { id });
  }

  browserSessionShowWindowSet(id: string, show: boolean): Promise<BrowserSessionView> {
    return this.ipc.invoke<BrowserSessionView>('browser_session_show_window_set', { id, show });
  }
}
