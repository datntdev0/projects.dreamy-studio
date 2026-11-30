import { type BrowserContext, chromium, type Page } from 'playwright-core';

import type { WorkerOptions } from './cli.js';

const ACTION_TIMEOUT = 30_000;
const NAVIGATION_TIMEOUT = 60_000;
const LAUNCH_ARGS = [
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-blink-features=AutomationControlled',
];

export class BrowserHost {
  private context: BrowserContext | null = null;
  private launching: Promise<BrowserContext> | null = null;

  constructor(private readonly options: WorkerOptions) {}

  get running(): boolean {
    return this.context !== null;
  }

  async page(): Promise<Page> {
    const context = await this.ensureContext();
    const page = context.pages()[0] ?? (await context.newPage());
    page.setDefaultTimeout(ACTION_TIMEOUT);
    page.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT);
    return page;
  }

  async reveal(page: Page): Promise<void> {
    const context = await this.ensureContext();
    const cdp = await context.newCDPSession(page);
    try {
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    } finally {
      await cdp.detach();
    }
    await page.bringToFront();
  }

  async close(): Promise<void> {
    const context = this.context ?? (await this.launching);
    this.context = null;
    this.launching = null;
    await context?.close();
  }

  private ensureContext(): Promise<BrowserContext> {
    if (this.context) {
      return Promise.resolve(this.context);
    }
    this.launching ??= this.launch();
    return this.launching;
  }

  private async launch(): Promise<BrowserContext> {
    try {
      const context = await chromium.launchPersistentContext(this.options.profileDir, {
        channel: 'chrome',
        headless: false,
        viewport: null,
        args: this.options.show ? LAUNCH_ARGS : [...LAUNCH_ARGS, '--start-minimized'],
      });
      context.on('close', this.handleClosed.bind(this, context));
      this.context = context;
      return context;
    } finally {
      this.launching = null;
    }
  }

  private handleClosed(context: BrowserContext): void {
    if (this.context === context) {
      this.context = null;
    }
  }
}
