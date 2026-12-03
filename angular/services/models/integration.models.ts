import { BackendDownload } from './backend.models';

export type CloudServiceKind = 'speech' | 'image';

export interface CloudVoice {
  id: string;
  name: string;
  gender: string;
  language: string;
  accent: string;
  category: string;
  description: string;
  previewUrl: string;
}

export type CloudCheckStatus = 'none' | 'checking' | 'ok' | 'error';

export interface CloudAccount {
  id: string;
  name: string;
  site: string;
  services: CloudServiceKind[];
  requiresKey: boolean;
  connected: boolean;
  keyHint: string;
  status: CloudCheckStatus;
  error: string;
  checkedAt: string;
}

export interface CloudCheckResult {
  ok: boolean;
  error: string;
  checkedAtMs: number;
}

export interface CloudCacheStatus {
  entries: number;
  bytes: number;
  limitBytes: number;
  dir: string;
}

export type BrowserSessionId = 'google-flow';

export type BrowserSessionStatus = 'none' | 'checking' | 'signedIn' | 'signedOut' | 'error';

export interface BrowserRuntime extends BackendDownload {
  version: string;
}

export interface BrowserInstallProgress {
  receivedBytes: number;
  totalBytes: number;
}

export interface BrowserSessionView {
  id: BrowserSessionId;
  name: string;
  site: string;
  services: CloudServiceKind[];
  runtime: BrowserRuntime;
  running: boolean;
  status: BrowserSessionStatus;
  accountHint: string;
  models: string[];
  checkedAt: number | null;
  error: string;
  showWindow: boolean;
}

export type LlmCapability = 'translation' | 'knowledge' | 'assistant';

export type LlmCheckStatus = 'none' | 'checking' | 'ok' | 'error';

export interface LlmInstall extends BackendDownload {
  version: string;
}

export type LlmUsageWindowId = 'session' | 'weekly';

export interface LlmUsageWindow {
  window: LlmUsageWindowId;
  group: string | null;
  usedPercent: number | null;
  resetsAt: string | null;
  resetsNote: string | null;
}

export interface LlmUsage {
  plan: string | null;
  windows: LlmUsageWindow[];
  checkedAtMs: number;
}

export interface LlmInstallProgress {
  receivedBytes: number;
  totalBytes: number;
}

export interface LlmCliView {
  id: string;
  name: string;
  command: string;
  caps: LlmCapability[];
  profileEnv: string | null;
  profileDir: string | null;
  loginCommand: string;
  canLogout: boolean;
  canDetectLogin: boolean;
  install: LlmInstall;
  probe: LlmProbe | null;
}

export type LlmEffort = 'low' | 'medium' | 'high';

export interface LlmFeatureSettings {
  provider: string | null;
  model: string;
  effort: LlmEffort | null;
  args: string;
}

export interface LlmFeature extends LlmFeatureSettings {
  id: LlmCapability;
}

export interface LlmView {
  providers: LlmCliView[];
  features: LlmFeature[];
}

export interface LlmProbe {
  id: string;
  version: string;
  ok: boolean;
  signedIn: boolean | null;
  account: string;
  error: string;
  latencyMs: number;
  checkedAtMs: number;
}

export interface LlmProvider extends Omit<LlmCliView, 'probe'> {
  version: string;
  signedIn: boolean | null;
  account: string;
  signing: boolean;
  status: LlmCheckStatus;
  error: string;
  latencyMs: number;
  checkedAt: string;
  usage: LlmUsage | null;
  usageLoading: boolean;
  usageError: string;
}

export type BackendCloudAccount = Partial<CloudAccount> & { id: string };

export const CLOUD_SERVICE_KINDS: CloudServiceKind[] = ['speech', 'image'];

export const DEFAULT_CLOUD_ACCOUNTS: CloudAccount[] = [
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    site: 'elevenlabs.io',
    services: ['speech', 'image'],
    requiresKey: true,
    connected: false,
    keyHint: '',
    status: 'none',
    error: '',
    checkedAt: '',
  },
  {
    id: 'edge-read-aloud',
    name: 'Microsoft Edge Read Aloud',
    site: 'microsoft.com/edge',
    services: ['speech'],
    requiresKey: false,
    connected: true,
    keyHint: '',
    status: 'none',
    error: '',
    checkedAt: '',
  },
];

export const CLOUD_DISCONNECTED: Partial<CloudAccount> = {
  connected: false,
  keyHint: '',
  status: 'none',
  error: '',
  checkedAt: '',
};

const KEY_HINT_MASK = '••••';
const KEY_HINT_LENGTH = 4;

export function keyHintOf(key: string): string {
  return `${KEY_HINT_MASK}${key.slice(-KEY_HINT_LENGTH)}`;
}

function mergeAccount(base: CloudAccount, item: BackendCloudAccount | undefined): CloudAccount {
  const merged = { ...base, ...item };
  const requiresKey = item?.requiresKey ?? base.requiresKey;
  return { ...merged, requiresKey, connected: requiresKey ? merged.connected : true };
}

export function mergeCloudCatalogue(list: BackendCloudAccount[]): CloudAccount[] {
  return DEFAULT_CLOUD_ACCOUNTS.map((base) =>
    mergeAccount(
      base,
      list.find((item) => item.id === base.id),
    ),
  );
}

export function isInstalled(provider: LlmProvider): boolean {
  return provider.install.state === 'installed';
}

export function isReady(provider: LlmProvider): boolean {
  return isInstalled(provider) && provider.status === 'ok' && provider.signedIn !== false;
}

export function uncheckedLlmProvider(view: Omit<LlmCliView, 'probe'>): LlmProvider {
  return {
    ...view,
    version: '',
    signedIn: null,
    account: '',
    signing: false,
    status: 'none',
    error: '',
    latencyMs: 0,
    checkedAt: '',
    usage: null,
    usageLoading: false,
    usageError: '',
  };
}
