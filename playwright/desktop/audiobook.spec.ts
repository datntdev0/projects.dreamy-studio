import { expect, test } from '@playwright/test';

import { NOVEL_PACKAGE } from '../scripts/package.ts';
import { useAppScope } from '../scripts/session.ts';

const { displayName } = NOVEL_PACKAGE;

const BLOCK_TEXT = 'Rain fell on the quiet harbor.';
const PROJECT_NAME = 'Harbor audiobook';
const STARTUP_TIMEOUT_MS = 90_000;

test.describe('Audiobook journey', () => {
  const scope = useAppScope();

  test('writes a script for a new audiobook project', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('audiobook');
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

    await test.step('writes the first block in scripting', async () => {
      await scope.ui.scripting.explorerExpand.click();
      await scope.ui.scripting.moduleRow.click();
      await scope.ui.scripting.emptyStart.click();
      await scope.ui.scripting.texts.first().fill(BLOCK_TEXT);

      await expect(scope.ui.scripting.texts.first()).toHaveText(BLOCK_TEXT);
    });
  });

  test('lists the scripted block as not voiced yet', async () => {
    await test.step('opens the audiobook module from the explorer', async () => {
      await scope.ui.audiobook.moduleRow.click();

      await expect(scope.ui.audiobook.tab).toBeVisible();
      await expect(scope.ui.audiobook.root).toBeVisible();
    });

    await test.step('shows the segment without audio', async () => {
      await expect(scope.ui.audiobook.segments).toHaveCount(1);
      await expect(scope.ui.audiobook.segmentTexts).toHaveText(BLOCK_TEXT);
      await expect(scope.ui.audiobook.playButtons).toBeDisabled();
    });
  });

  test('jumps back to the block in scripting', async () => {
    await test.step('edits the segment', async () => {
      await scope.ui.audiobook.editButtons.click();

      await expect(scope.ui.scripting.root).toBeVisible();
    });

    await test.step('lands on the block of the segment', async () => {
      await expect(scope.ui.scripting.blocks).toHaveCount(1);
      await expect(scope.ui.scripting.texts.first()).toHaveText(BLOCK_TEXT);
    });
  });
});
