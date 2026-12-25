export type BackendStatus = 'starting' | 'running' | 'stopped' | 'error';

export type BackendDevice = 'cpu' | 'cuda';

export type DownloadState = 'none' | 'downloading' | 'installed' | 'error';

export interface BackendDownload {
  state: DownloadState;
  receivedBytes: number;
  totalBytes: number;
  error: string;
}

export interface BackendServer {
  status: BackendStatus;
  port: number | null;
  version: string;
  pythonVersion: string;
  startedAt: string | null;
  latencyMs: number | null;
  checkedAt: string;
  error: string;
}

export interface BackendGpu {
  found: boolean;
  name: string;
  vramMb: number;
  driver: string;
  computeCapability: string;
  cudaSupported: boolean;
}

export interface BackendView {
  server: BackendServer;
  gpu: BackendGpu;
  device: BackendDevice;
  modelsDir: string;
}

export interface RemoteView extends BackendView {
  url: string;
  keyHint: string;
  active: boolean;
}

export interface TtsVoicePreset {
  id: string;
  name: string;
  gender: string;
  region: string;
  style: string;
}

export interface TtsModel extends BackendDownload {
  id: string;
  name: string;
  source: string;
  languages: string[];
  cloning: boolean;
  gpuRecommended: boolean;
  sources: string[];
  presets: TtsVoicePreset[];
  license: string;
  commercialUse: boolean;
  version: string;
  installedVersion: string;
}

export const NO_SERVER: BackendServer = {
  status: 'stopped',
  port: null,
  version: '',
  pythonVersion: '',
  startedAt: null,
  latencyMs: null,
  checkedAt: '',
  error: '',
};

export const NO_GPU: BackendGpu = {
  found: false,
  name: '',
  vramMb: 0,
  driver: '',
  computeCapability: '',
  cudaSupported: false,
};

export function toView(raw: Partial<BackendView> | null | undefined): BackendView {
  return {
    server: { ...NO_SERVER, ...raw?.server },
    gpu: { ...NO_GPU, ...raw?.gpu },
    device: raw?.device === 'cuda' ? 'cuda' : 'cpu',
    modelsDir: raw?.modelsDir ?? '',
  };
}

export function toRemoteView(raw: Partial<RemoteView> | null | undefined): RemoteView {
  return {
    ...toView(raw),
    url: raw?.url ?? '',
    keyHint: raw?.keyHint ?? '',
    active: raw?.active === true,
  };
}

export function toModels(raw: TtsModel[] | null | undefined): TtsModel[] {
  return Array.isArray(raw) ? raw : [];
}
