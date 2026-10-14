import { mkdir } from 'node:fs/promises';
import { basename } from 'node:path';

import { expect, test, type TestInfo } from '@playwright/test';

import { NovelAnalyzeDialog } from '../pages/analyze.ts';
import { AssistantPage } from '../pages/assistant.ts';
import { AudiobookPage } from '../pages/audiobook.ts';
import { ConfirmDialog } from '../pages/confirm.ts';
import { NovelEditorDialog } from '../pages/editor.ts';
import { HomePage } from '../pages/home.ts';
import { LibraryImagesPage } from '../pages/images.ts';
import { NovelImportDialog } from '../pages/import.ts';
import { NovelKnowledgePage } from '../pages/knowledge.ts';
import { LibraryPage } from '../pages/library.ts';
import { LookbookPage } from '../pages/lookbook.ts';
import { NovelPage } from '../pages/novel.ts';
import { NovelsPage } from '../pages/novels.ts';
import { ProjectCreateDialog } from '../pages/project-create.ts';
import { ProjectsPage } from '../pages/projects.ts';
import { LibraryPromptsPage } from '../pages/prompts.ts';
import { ScriptingPage } from '../pages/scripting.ts';
import { NovelSearchPanel } from '../pages/search.ts';
import { type AgentFeature, SettingsDialog } from '../pages/settings.ts';
import { SetupPage } from '../pages/setup.ts';
import { SplashPage } from '../pages/splash.ts';
import { StorybookPage } from '../pages/storybook.ts';
import { SwitchDialog } from '../pages/switch.ts';
import { TitlebarPage } from '../pages/titlebar.ts';
import { NovelTranslateDialog } from '../pages/translate.ts';
import { NovelTranslationPage } from '../pages/translation.ts';
import { LibraryUploadDialog } from '../pages/upload.ts';
import { AppSession } from './app.ts';
import { type FakeDownloads, startFakeDownloads } from './downloads.ts';
import { libraryImagePath, writeLibraryImage } from './image.ts';
import { NOVEL_PACKAGE, novelPackagePath, writeNovelPackage } from './package.ts';
import { FolderPicker, ImagePicker, PackagePicker } from './picker.ts';
import { createSandbox, type Sandbox } from './sandbox.ts';

const AGENT_ACCOUNT = 'mock.agent@example.com';
const STARTUP_TIMEOUT_MS = 90_000;

export interface Ui {
  readonly assistant: AssistantPage;
  readonly audiobook: AudiobookPage;
  readonly confirm: ConfirmDialog;
  readonly home: HomePage;
  readonly library: LibraryPage;
  readonly libraryImages: LibraryImagesPage;
  readonly libraryPrompts: LibraryPromptsPage;
  readonly libraryUpload: LibraryUploadDialog;
  readonly lookbook: LookbookPage;
  readonly novel: NovelPage;
  readonly novelAnalyze: NovelAnalyzeDialog;
  readonly novelEditor: NovelEditorDialog;
  readonly novelImport: NovelImportDialog;
  readonly novelKnowledge: NovelKnowledgePage;
  readonly novels: NovelsPage;
  readonly novelSearch: NovelSearchPanel;
  readonly novelTranslate: NovelTranslateDialog;
  readonly novelTranslation: NovelTranslationPage;
  readonly projectCreate: ProjectCreateDialog;
  readonly projects: ProjectsPage;
  readonly scripting: ScriptingPage;
  readonly settings: SettingsDialog;
  readonly setup: SetupPage;
  readonly splash: SplashPage;
  readonly storybook: StorybookPage;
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

  get imagePicker(): ImagePicker {
    return new ImagePicker(this.app.page);
  }

  get packagePicker(): PackagePicker {
    return new PackagePicker(this.app.page);
  }

  get picker(): FolderPicker {
    return new FolderPicker(this.app.page);
  }

  get ui(): Ui {
    const page = this.app.page;
    return {
      assistant: new AssistantPage(page),
      audiobook: new AudiobookPage(page),
      confirm: new ConfirmDialog(page),
      home: new HomePage(page),
      library: new LibraryPage(page),
      libraryImages: new LibraryImagesPage(page),
      libraryPrompts: new LibraryPromptsPage(page),
      libraryUpload: new LibraryUploadDialog(page),
      lookbook: new LookbookPage(page),
      novel: new NovelPage(page),
      novelAnalyze: new NovelAnalyzeDialog(page),
      novelEditor: new NovelEditorDialog(page),
      novelImport: new NovelImportDialog(page),
      novelKnowledge: new NovelKnowledgePage(page),
      novels: new NovelsPage(page),
      novelSearch: new NovelSearchPanel(page),
      novelTranslate: new NovelTranslateDialog(page),
      novelTranslation: new NovelTranslationPage(page),
      projectCreate: new ProjectCreateDialog(page),
      projects: new ProjectsPage(page),
      scripting: new ScriptingPage(page),
      settings: new SettingsDialog(page),
      setup: new SetupPage(page),
      splash: new SplashPage(page),
      storybook: new StorybookPage(page),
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

  async hideInspector(): Promise<void> {
    await test.step('hides the inspector that covers the editor', async () => {
      await this.ui.titlebar.viewMenu.click();
      await this.ui.titlebar.toggleInspectorItem.click();
    });
  }

  async importNovel(paragraphs?: readonly string[]): Promise<void> {
    await test.step('imports the novel package', async () => {
      const file = await this.writeNovelPackage(paragraphs);
      await this.ui.novels.railItem.click();
      await this.ui.novels.importButton.click();
      await this.packagePicker.answer(file);
      await this.ui.novelImport.pick.click();
      await this.ui.novelImport.check.click();
      await expect(this.ui.novelImport.resultOk).toBeVisible();
      await this.ui.novelImport.next.click();
      await this.ui.novelImport.submit.click();

      await expect(this.ui.novelImport.root).toBeHidden();
      await expect(this.ui.novels.cards).toContainText(NOVEL_PACKAGE.displayName);
    });
  }

  launch(): Promise<void> {
    return this.app.start({ DREAMY_SETUP_MANIFEST: this.downloads.manifestFile });
  }

  async open(): Promise<void> {
    this.sandbox = await createSandbox();
    this.downloads = await startFakeDownloads(this.sandbox.root);
    this.app = new AppSession(this.sandbox);
  }

  async openNovel(): Promise<void> {
    await test.step('opens the imported novel', async () => {
      await this.ui.novels.cards.dblclick();

      await expect(this.ui.novel.tab).toContainText(NOVEL_PACKAGE.displayName);
      await expect(this.ui.novel.chapterRows).toHaveCount(1);
    });
  }

  async setUpMockAgent(feature: AgentFeature): Promise<void> {
    await test.step('opens the agents settings', async () => {
      await this.ui.settings.railItem.click();
      await this.ui.settings.agentsNav.click();

      await expect(this.ui.settings.claudeInstall).toBeVisible();
    });

    await test.step('downloads the agent and checks its account', async () => {
      await this.ui.settings.claudeInstall.click();

      await expect(this.ui.settings.claudeAccount).toHaveText(AGENT_ACCOUNT);
    });

    await test.step(`assigns the agent to the ${feature} feature`, async () => {
      await this.ui.settings.featuresTab.click();
      await this.ui.settings.featureProvider(feature).click();
      await this.ui.settings.featureProviderOption(feature, 'claude').click();

      await expect(this.ui.settings.featureProvider(feature)).toContainText('Claude');
    });

    await test.step('closes the settings', async () => {
      await this.ui.settings.close.click();

      await expect(this.ui.settings.root).toBeHidden();
    });
  }

  writeLibraryImage(): Promise<string> {
    return writeLibraryImage(libraryImagePath(this.sandbox.root));
  }

  writeNovelPackage(paragraphs?: readonly string[]): Promise<string> {
    return writeNovelPackage(novelPackagePath(this.sandbox.root), paragraphs);
  }
}
