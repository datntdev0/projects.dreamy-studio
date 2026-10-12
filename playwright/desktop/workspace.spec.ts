import { mkdir } from 'node:fs/promises';
import { basename } from 'node:path';

import { expect, test } from '@playwright/test';

import { useAppScope } from '../scripts/session.ts';

const STARTUP_TIMEOUT_MS = 90_000;

test.describe('Workspace startup', () => {
  const scope = useAppScope();

  test('shows the setup download on first open', async () => {
    await test.step('starts the app with nothing downloaded', async () => {
      await scope.launch();
    });

    await test.step('waits on the setup screen while the runtime downloads', async () => {
      await expect(scope.ui.setup.root).toBeVisible();
      await expect(scope.ui.setup.downloadingItems).toHaveCount(1);
      await expect(scope.ui.splash.root).toBeHidden();
    });
  });

  test('opens the home page of a picked workspace', async () => {
    const folder = scope.sandbox.workspace('novels');

    await test.step('shows the workspace list once the download finishes', async () => {
      scope.downloads.release();

      await expect(scope.ui.splash.root).toBeVisible({ timeout: STARTUP_TIMEOUT_MS });
      await expect(scope.ui.setup.root).toBeHidden();
      await expect(scope.ui.splash.firstRun).toBeVisible();
    });

    await test.step('picks a workspace folder', async () => {
      await mkdir(folder, { recursive: true });
      await scope.picker.answer(folder);
      await scope.ui.splash.openWorkspace.click();
    });

    await test.step('opens the home page of the workspace', async () => {
      await expect(scope.ui.home.root).toBeVisible();
      await expect(scope.ui.home.workspaceName).toHaveText(basename(folder));
    });
  });

  test('switches workspace from an open workspace', async () => {
    const folder = scope.sandbox.workspace('stories');

    await test.step('opens the switch dialog from the file menu', async () => {
      await scope.ui.titlebar.fileMenu.click();
      await scope.ui.titlebar.openWorkspaceItem.click();

      await expect(scope.ui.switchDialog.root).toBeVisible();
    });

    await test.step('picks another workspace folder', async () => {
      await mkdir(folder, { recursive: true });
      await scope.picker.answer(folder);
      await scope.ui.switchDialog.openFolder.click();
    });

    await test.step('opens the home page of the other workspace', async () => {
      await expect(scope.ui.home.workspaceName).toHaveText(basename(folder));
      await expect(scope.ui.switchDialog.root).toBeHidden();
    });
  });
});
