import type { Page } from '@playwright/test';

import { launchApp, type RunningApp } from './launch.ts';
import type { Sandbox } from './sandbox.ts';

export class AppSession {
  private running: RunningApp | null = null;

  constructor(private readonly sandbox: Sandbox) {}

  get isRunning(): boolean {
    return this.running !== null;
  }

  get page(): Page {
    if (this.running === null) {
      throw new Error('the app is not running');
    }
    return this.running.page;
  }

  async start(env: NodeJS.ProcessEnv = {}): Promise<void> {
    if (this.running !== null) {
      return;
    }
    this.running = await launchApp({
      dataDir: this.sandbox.dataDir,
      env,
      webviewDir: this.sandbox.webviewDir,
    });
  }

  async stop(): Promise<void> {
    const running = this.running;
    this.running = null;
    await running?.stop();
  }
}
