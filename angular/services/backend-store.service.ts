import { inject, Injectable } from '@angular/core';
import { BackendView, RemoteView, toModels, toRemoteView } from '@services/models/backend.models';
import { TtsModel } from '@services/models/backend.models';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

export type BackendTarget = 'local' | 'remote';

interface BackendCommands {
  status: string;
  models: string;
  modelDownload: string;
  modelCancel: string;
  modelRemove: string;
}

const LOCAL_COMMANDS: BackendCommands = {
  status: 'backend_status',
  models: 'backend_model_list',
  modelDownload: 'backend_model_download',
  modelCancel: 'backend_model_cancel',
  modelRemove: 'backend_model_remove',
};

const REMOTE_COMMANDS: BackendCommands = {
  status: 'backend_remote_status',
  models: 'backend_remote_model_list',
  modelDownload: 'backend_remote_model_download',
  modelCancel: 'backend_remote_model_cancel',
  modelRemove: 'backend_remote_model_remove',
};

const COMMANDS: Record<BackendTarget, BackendCommands> = {
  local: LOCAL_COMMANDS,
  remote: REMOTE_COMMANDS,
};

@Injectable({ providedIn: 'root' })
export class BackendStoreService {
  private readonly ipc = inject(DesktopIpcService);

  status<V extends BackendView>(target: BackendTarget): Promise<Partial<V> | null | undefined> {
    return this.ipc.invoke<Partial<V> | null | undefined>(COMMANDS[target].status);
  }

  async listModels(target: BackendTarget): Promise<TtsModel[]> {
    return toModels(await this.ipc.invoke<TtsModel[] | null>(COMMANDS[target].models));
  }

  downloadModel(target: BackendTarget, id: string): Promise<void> {
    return this.ipc.invoke<void>(COMMANDS[target].modelDownload, { id });
  }

  cancelModel(target: BackendTarget, id: string): Promise<void> {
    return this.ipc.invoke<void>(COMMANDS[target].modelCancel, { id });
  }

  removeModel(target: BackendTarget, id: string): Promise<void> {
    return this.ipc.invoke<void>(COMMANDS[target].modelRemove, { id });
  }

  restart(): Promise<void> {
    return this.ipc.invoke<void>('backend_restart');
  }

  openLogs(): Promise<void> {
    return this.ipc.invoke<void>('backend_logs_open');
  }

  openModelsDir(): Promise<void> {
    return this.ipc.invoke<void>('backend_models_open');
  }

  async connectRemote(url: string, apiKey: string): Promise<RemoteView> {
    return toRemoteView(
      await this.ipc.invoke<Partial<RemoteView>>('backend_remote_connect', { url, apiKey }),
    );
  }

  disconnectRemote(): Promise<void> {
    return this.ipc.invoke<void>('backend_remote_disconnect');
  }

  setRemoteActive(active: boolean): Promise<void> {
    return this.ipc.invoke<void>('backend_remote_active_set', { active });
  }
}
