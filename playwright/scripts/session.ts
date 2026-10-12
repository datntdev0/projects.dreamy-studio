import { test, type TestInfo } from '@playwright/test';

import { HomePage } from '../pages/home.ts';
import { SetupPage } from '../pages/setup.ts';
import { SplashPage } from '../pages/splash.ts';
import { SwitchDialog } from '../pages/switch.ts';
import { TitlebarPage } from '../pages/titlebar.ts';
import { AppSession } from './app.ts';
import { type FakeDownloads, startFakeDownloads } from './downloads.ts';
import { FolderPicker } from './picker.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

export interface Ui {
  readonly home: HomePage;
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

  get picker(): FolderPicker {
    return new FolderPicker(this.app.page);
  }

  get ui(): Ui {
    const page = this.app.page;
    return {
      home: new HomePage(page),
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

  launch(): Promise<void> {
    return this.app.start({ DREAMY_SETUP_MANIFEST: this.downloads.manifestFile });
  }

  async open(): Promise<void> {
    this.sandbox = await createSandbox();
    this.downloads = await startFakeDownloads(this.sandbox.root);
    this.app = new AppSession(this.sandbox);
  }
}
