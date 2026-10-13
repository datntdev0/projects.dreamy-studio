import { mkdir } from 'node:fs/promises';
import { basename } from 'node:path';

import { expect, test, type TestInfo } from '@playwright/test';

import { ConfirmDialog } from '../pages/confirm.ts';
import { HomePage } from '../pages/home.ts';
import { NovelImportDialog } from '../pages/import.ts';
import { NovelPage } from '../pages/novel.ts';
import { NovelsPage } from '../pages/novels.ts';
import { NovelSearchPanel } from '../pages/search.ts';
import { SetupPage } from '../pages/setup.ts';
import { SplashPage } from '../pages/splash.ts';
import { SwitchDialog } from '../pages/switch.ts';
import { TitlebarPage } from '../pages/titlebar.ts';
import { AppSession } from './app.ts';
import { type FakeDownloads, startFakeDownloads } from './downloads.ts';
import { novelPackagePath, writeNovelPackage } from './package.ts';
import { FolderPicker, PackagePicker } from './picker.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

const STARTUP_TIMEOUT_MS = 90_000;

export interface Ui {
  readonly confirm: ConfirmDialog;
  readonly home: HomePage;
  readonly novel: NovelPage;
  readonly novelImport: NovelImportDialog;
  readonly novels: NovelsPage;
  readonly novelSearch: NovelSearchPanel;
  readonly setup: SetupPage;
  readonly splash: SplashPage;
  readonly switchDialog: SwitchDialog;
  readonly titlebar: TitlebarPage;
}

export function useAppScope(): AppScope {
  const scope = new AppScope();
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(() => scope.open());
  // eslint-disable-next-line no-empty-pattern
  test.afterEach(async ({}, testInfo) => scope.captureFailure(testInfo));
  test.afterAll(() => scope.close());
  return scope;
}

export class AppScope {
  app!: AppSession;
  downloads!: FakeDownloads;
  sandbox!: Sandbox;

  get packagePicker(): PackagePicker {
    return new PackagePicker(this.app.page);
  }

  get picker(): FolderPicker {
    return new FolderPicker(this.app.page);
  }

  get ui(): Ui {
    const page = this.app.page;
    return {
      confirm: new ConfirmDialog(page),
      home: new HomePage(page),
      novel: new NovelPage(page),
      novelImport: new NovelImportDialog(page),
      novels: new NovelsPage(page),
      novelSearch: new NovelSearchPanel(page),
      setup: new SetupPage(page),
      splash: new SplashPage(page),
      switchDialog: new SwitchDialog(page),
      titlebar: new TitlebarPage(page),
    };
  }

  async captureFailure(testInfo: TestInfo): Promise<void> {
    if (testInfo.status === testInfo.expectedStatus || !this.app.isRunning) {
      return;
    }
    const body = await this.app.page.screenshot().catch(() => null);
    if (body) {
      await testInfo.attach('failure', { body, contentType: 'image/png' });
    }
  }

  async close(): Promise<void> {
    await this.app.stop();
    await this.downloads.stop();
    await this.sandbox.dispose();
  }

  async enterWorkspace(name: string): Promise<void> {
    const folder = this.sandbox.workspace(name);
    await this.launch();
    this.downloads.release();
    await expect(this.ui.splash.firstRun).toBeVisible({ timeout: STARTUP_TIMEOUT_MS });
    await mkdir(folder, { recursive: true });
    await this.picker.answer(folder);
    await this.ui.splash.openWorkspace.click();
    await expect(this.ui.home.workspaceName).toHaveText(basename(folder));
  }

  launch(): Promise<void> {
    return this.app.start({ DREAMY_SETUP_MANIFEST: this.downloads.manifestFile });
  }

  async open(): Promise<void> {
    this.sandbox = await createSandbox();
    this.downloads = await startFakeDownloads(this.sandbox.root);
    this.app = new AppSession(this.sandbox);
  }

  writeNovelPackage(): Promise<string> {
    return writeNovelPackage(novelPackagePath(this.sandbox.root));
  }
}
