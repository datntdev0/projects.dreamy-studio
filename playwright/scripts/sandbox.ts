import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REMOVE_ATTEMPTS = 5;
const REMOVE_DELAY_MS = 300;

export async function createSandbox(): Promise<Sandbox> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dreamy-playwright-')));
  return new Sandbox(root);
}

function pause(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

export class Sandbox {
  constructor(readonly root: string) {}

  get dataDir(): string {
    return join(this.root, 'data');
  }

  get webviewDir(): string {
    return join(this.root, 'webview');
  }

  async dispose(): Promise<void> {
    for (let attempt = 1; attempt <= REMOVE_ATTEMPTS; attempt += 1) {
      if (await this.tryRemove()) {
        return;
      }
      await pause(REMOVE_DELAY_MS);
    }
  }

  workspace(name: string): string {
    return join(this.root, 'workspaces', name);
  }

  private async tryRemove(): Promise<boolean> {
    try {
      await rm(this.root, { recursive: true, force: true });
      return true;
    } catch {
      return false;
    }
  }
}
