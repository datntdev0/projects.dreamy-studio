import { expect, test } from '@playwright/test';

import { NOVEL_PACKAGE } from '../scripts/package.ts';
import { useAppScope } from '../scripts/session.ts';

const { displayName } = NOVEL_PACKAGE;

const BLOCK_TEXT = 'Rain fell on the quiet harbor.';
const PRESET_BADGE = 'AUDIOBOOK';
const PROJECT_NAME = 'Harbor audiobook';
const STARTUP_TIMEOUT_MS = 90_000;

test.describe('Scripting journey', () => {
  const scope = useAppScope();

  test('opens the scripting module of a new project', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('scripting');
    });

    await scope.importNovel();

    await test.step('creates an audiobook project from the novel', async () => {
      await scope.ui.projects.railItem.click();
      await scope.ui.projects.createButton.click();
      await scope.ui.projectCreate.nameInput.fill(PROJECT_NAME);
      await scope.ui.projectCreate.novelTrigger.click();
      await scope.ui.projectCreate.novelOption(displayName).click();
      await scope.ui.projectCreate.submit.click();

      await expect(scope.ui.projects.cards).toContainText(PROJECT_NAME);
    });

    await test.step('opens the scripting module from the explorer', async () => {
      await scope.ui.scripting.explorerExpand.click();
      await scope.ui.scripting.moduleRow.click();

      await expect(scope.ui.scripting.tab).toBeVisible();
      await expect(scope.ui.scripting.root).toBeVisible();
    });
  });

  test('shows the chapter without a script yet', async () => {
    await test.step('applies the audiobook preset of the template', async () => {
      await expect(scope.ui.scripting.presetBadge).toBeVisible();
      await expect(scope.ui.scripting.presetBadge).toHaveText(PRESET_BADGE);
    });

    await test.step('offers to start writing the chapter', async () => {
      await expect(scope.ui.scripting.emptyStart).toBeVisible();
      await expect(scope.ui.scripting.blocks).toHaveCount(0);
    });
  });

  test('writes the first block by hand', async () => {
    await test.step('starts writing the chapter', async () => {
      await scope.ui.scripting.emptyStart.click();

      await expect(scope.ui.scripting.blocks).toHaveCount(1);
    });

    await test.step('types the text of the block', async () => {
      await scope.ui.scripting.texts.first().fill(BLOCK_TEXT);

      await expect(scope.ui.scripting.texts.first()).toHaveText(BLOCK_TEXT);
    });
  });

  test('keeps the script after reopening the module', async () => {
    await test.step('closes the scripting tab', async () => {
      await scope.ui.scripting.closeTab.click();

      await expect(scope.ui.scripting.tab).toBeHidden();
    });

    await test.step('reopens it and finds the written block', async () => {
      await scope.ui.scripting.moduleRow.click();

      await expect(scope.ui.scripting.blocks).toHaveCount(1);
      await expect(scope.ui.scripting.texts.first()).toHaveText(BLOCK_TEXT);
    });
  });
});
