import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';

import { type Browser, chromium, type Page } from '@playwright/test';

import { appExecutable, appLanguage } from './paths.ts';

export interface LaunchOptions {
  readonly dataDir: string;
  readonly env: NodeJS.ProcessEnv;
  readonly webviewDir: string;
}

const CONNECT_TIMEOUT_MS = 60_000;
const CONNECT_RETRY_MS = 500;

export async function launchApp(options: LaunchOptions): Promise<RunningApp> {
  await mkdir(options.webviewDir, { recursive: true });
  const port = await freePort();
  const child = spawnApp(options, port);
  try {
    const browser = await connect(port, child);
    return new RunningApp(browser, await firstPage(browser), child);
  } catch (error) {
    await killTree(child);
    throw error;
  }
}

async function connect(port: number, child: ChildProcess): Promise<Browser> {
  const deadline = Date.now() + CONNECT_TIMEOUT_MS;
  let last: unknown = null;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`the app exited early with code ${child.exitCode}`);
    }
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch (error) {
      last = error;
      await pause(CONNECT_RETRY_MS);
    }
  }
  throw new Error(`cannot attach to the app webview on port ${port}: ${String(last)}`);
}

async function firstPage(browser: Browser): Promise<Page> {
  const deadline = Date.now() + CONNECT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const pages = browser.contexts().flatMap((context) => context.pages());
    const page = pages.find((candidate) => candidate.url().startsWith('http'));
    if (page) {
      return page;
    }
    await pause(CONNECT_RETRY_MS);
  }
  throw new Error('the app did not open a page');
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

function killTree(child: ChildProcess): Promise<void> {
  return new Promise((done) => {
    if (child.pid === undefined || child.exitCode !== null) {
      done();
      return;
    }
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => done());
  });
}

function pause(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

function spawnApp(options: LaunchOptions, port: number): ChildProcess {
  return spawn(appExecutable(), [], {
    stdio: 'ignore',
    windowsHide: false,
    env: {
      ...process.env,
      ...options.env,
      DREAMY_STUDIO_DATA_DIR: options.dataDir,
      WEBVIEW2_USER_DATA_FOLDER: options.webviewDir,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --lang=${appLanguage()}`,
    },
  });
}

export class RunningApp {
  constructor(
    readonly browser: Browser,
    readonly page: Page,
    private readonly child: ChildProcess,
  ) {}

  async stop(): Promise<void> {
    await this.browser.close().catch(() => undefined);
    await killTree(this.child);
  }
}
