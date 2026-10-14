import { expect, test } from '@playwright/test';

import { NOVEL_PACKAGE } from '../scripts/package.ts';
import { useAppScope } from '../scripts/session.ts';

const { displayName } = NOVEL_PACKAGE;

const ENTRY_DESCRIPTION = 'A weathered sailor with a salt-white beard.';
const ENTRY_NAME = 'Old sailor';
const PROJECT_NAME = 'Harbor lookbook';
const STARTUP_TIMEOUT_MS = 90_000;
const VARIANT_NAME = 'Winter coat';

test.describe('Lookbook journey', () => {
  const scope = useAppScope();

  test('opens the lookbook of a new project', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('lookbook');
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

    await test.step('opens the lookbook module from the explorer', async () => {
      await scope.ui.lookbook.explorerExpand.click();
      await scope.ui.lookbook.moduleRow.click();

      await expect(scope.ui.lookbook.tab).toBeVisible();
      await expect(scope.ui.lookbook.root).toBeVisible();
    });

    await test.step('starts with an empty board', async () => {
      await expect(scope.ui.lookbook.empty).toBeVisible();
      await expect(scope.ui.lookbook.entryRows).toHaveCount(0);
    });
  });

  test('creates a character and renames it', async () => {
    await test.step('creates the first character by hand', async () => {
      await scope.ui.lookbook.createEntry.click();

      await expect(scope.ui.lookbook.entryRows).toHaveCount(1);
      await expect(scope.ui.lookbook.variantCards).toHaveCount(1);
    });

    await test.step('renames it from the inspector', async () => {
      await scope.ui.lookbook.inspectorName.fill(ENTRY_NAME);
      await scope.ui.lookbook.inspectorName.press('Enter');

      await expect(scope.ui.lookbook.entryName).toHaveText(ENTRY_NAME);
      await expect(scope.ui.lookbook.entryRows).toContainText(ENTRY_NAME);
    });
  });

  test('describes the character and adds a variant', async () => {
    await test.step('writes the description in the inspector', async () => {
      await scope.ui.lookbook.inspectorDescription.fill(ENTRY_DESCRIPTION);
      await scope.ui.lookbook.inspectorDescription.blur();

      await expect(scope.ui.lookbook.entryDescription).toHaveText(ENTRY_DESCRIPTION);
    });

    await test.step('adds a variant and names it', async () => {
      await scope.ui.lookbook.addVariant.click();

      await expect(scope.ui.lookbook.variantCards).toHaveCount(2);
      await scope.ui.lookbook.variantNames.first().fill(VARIANT_NAME);
      await scope.ui.lookbook.variantNames.first().press('Enter');

      await expect(scope.ui.lookbook.variantNames.first()).toHaveValue(VARIANT_NAME);
    });
  });

  test('keeps the lookbook after reopening the module', async () => {
    await test.step('closes the lookbook tab', async () => {
      await scope.ui.lookbook.closeTab.click();

      await expect(scope.ui.lookbook.tab).toBeHidden();
    });

    await test.step('reopens it and finds the character', async () => {
      await scope.ui.lookbook.moduleRow.click();

      await expect(scope.ui.lookbook.entryRows).toHaveCount(1);
      await expect(scope.ui.lookbook.entryName).toHaveText(ENTRY_NAME);
      await expect(scope.ui.lookbook.entryDescription).toHaveText(ENTRY_DESCRIPTION);
    });

    await test.step('finds the added variant', async () => {
      await expect(scope.ui.lookbook.variantCards).toHaveCount(2);
      await expect(scope.ui.lookbook.variantNames.first()).toHaveValue(VARIANT_NAME);
    });
  });
});
