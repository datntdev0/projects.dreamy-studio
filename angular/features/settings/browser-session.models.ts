import { BackendDownload } from './backend.models';
import { CloudServiceKind } from './cloud.models';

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
