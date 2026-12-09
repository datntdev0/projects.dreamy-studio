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

export type AgentCapability = 'translation' | 'knowledge' | 'assistant' | 'workflow' | 'verifier';

export type AgentCheckStatus = 'none' | 'checking' | 'ok' | 'error';

export interface AgentInstall extends BackendDownload {
  version: string;
}

export type AgentUsageWindowId = 'session' | 'weekly';

export interface AgentUsageWindow {
  window: AgentUsageWindowId;
  group: string | null;
  usedPercent: number | null;
  resetsAt: string | null;
  resetsNote: string | null;
}

export interface AgentUsage {
  plan: string | null;
  windows: AgentUsageWindow[];
  checkedAtMs: number;
}

export interface AgentInstallProgress {
  receivedBytes: number;
  totalBytes: number;
}

export interface AgentCliView {
  id: string;
  name: string;
  command: string;
  caps: AgentCapability[];
  profileEnv: string | null;
  profileDir: string | null;
  loginCommand: string;
  canLogout: boolean;
  canDetectLogin: boolean;
  install: AgentInstall;
  probe: AgentProbe | null;
}

export type AgentEffort = 'low' | 'medium' | 'high';

export interface AgentFeatureSettings {
  provider: string | null;
  model: string;
  effort: AgentEffort | null;
  args: string;
}

export interface AgentFeature extends AgentFeatureSettings {
  id: AgentCapability;
}

export interface AgentView {
  providers: AgentCliView[];
  features: AgentFeature[];
}

export interface AgentProbe {
  id: string;
  version: string;
  ok: boolean;
  signedIn: boolean | null;
  account: string;
  error: string;
  latencyMs: number;
  checkedAtMs: number;
}

export interface AgentProvider extends Omit<AgentCliView, 'probe'> {
  version: string;
  signedIn: boolean | null;
  account: string;
  signing: boolean;
  status: AgentCheckStatus;
  error: string;
  latencyMs: number;
  checkedAt: string;
  usage: AgentUsage | null;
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

export function isInstalled(provider: AgentProvider): boolean {
  return provider.install.state === 'installed';
}

export function isReady(provider: AgentProvider): boolean {
  return isInstalled(provider) && provider.status === 'ok' && provider.signedIn !== false;
}

export function uncheckedAgentProvider(view: Omit<AgentCliView, 'probe'>): AgentProvider {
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

export interface AgentAssignment {
  feature: AgentFeature;
  provider: AgentProvider;
}

export function agentAssignmentOf(
  features: AgentFeature[],
  providers: AgentProvider[],
  id: AgentCapability,
): AgentAssignment | null {
  const feature = features.find((item) => item.id === id);
  const provider = providers.find((item) => item.id === feature?.provider);
  return feature && provider ? { feature, provider } : null;
}

export function isBrowserConnected(view: BrowserSessionView): boolean {
  return view.status === 'signedIn' && view.runtime.state === 'installed';
}
