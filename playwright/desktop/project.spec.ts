import { expect, test } from '@playwright/test';

import { NOVEL_PACKAGE } from '../scripts/package.ts';
import { useAppScope } from '../scripts/session.ts';

const { displayName } = NOVEL_PACKAGE;

const PROJECT_DESCRIPTION = 'Narrated by one voice';
const PROJECT_NAME = 'Pilot audiobook';
const PROJECT_RENAMED = 'Final audiobook';
const STARTUP_TIMEOUT_MS = 90_000;

test.describe('Project journey', () => {
  const scope = useAppScope();

  test('opens an empty project catalog', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('projects');
    });

    await scope.importNovel();

    await test.step('lists no project yet', async () => {
      await scope.ui.projects.railItem.click();

      await expect(scope.ui.projects.root).toBeVisible();
      await expect(scope.ui.projects.empty).toBeVisible();
    });
  });

  test('creates a project from the imported novel', async () => {
    await test.step('opens the create dialog and names the project', async () => {
      await scope.ui.projects.createButton.click();
      await scope.ui.projectCreate.nameInput.fill(PROJECT_NAME);

      await expect(scope.ui.projectCreate.root).toBeVisible();
    });

    await test.step('picks the novel as the source', async () => {
      await scope.ui.projectCreate.novelTrigger.click();
      await scope.ui.projectCreate.novelOption(displayName).click();
      await scope.ui.projectCreate.submit.click();
    });

    await test.step('shows the new project selected in the list', async () => {
      await expect(scope.ui.projectCreate.root).toBeHidden();
      await expect(scope.ui.projects.cards).toHaveCount(1);
      await expect(scope.ui.projects.cards).toContainText(PROJECT_NAME);
      await expect(scope.ui.projects.nameInput).toHaveValue(PROJECT_NAME);
      await expect(scope.ui.projects.sourceList).toContainText(displayName);
    });
  });

  test('edits the project in the inspector', async () => {
    await test.step('renames the project', async () => {
      await scope.ui.projects.nameInput.fill(PROJECT_RENAMED);
      await scope.ui.projects.nameInput.press('Enter');

      await expect(scope.ui.projects.cards).toContainText(PROJECT_RENAMED);
    });

    await test.step('describes the project', async () => {
      await scope.ui.projects.descriptionInput.fill(PROJECT_DESCRIPTION);
      await scope.ui.projects.descriptionInput.blur();

      await expect(scope.ui.projects.descriptionInput).toHaveValue(PROJECT_DESCRIPTION);
      await expect(scope.ui.projects.cards).toContainText(PROJECT_RENAMED);
    });
  });

  test('archives and restores the project', async () => {
    await test.step('archives it from the inspector', async () => {
      await scope.ui.projects.archiveButton.click();

      await expect(scope.ui.projects.cards).toHaveClass(/is-archived/);
    });

    await test.step('restores it from the inspector', async () => {
      await scope.ui.projects.archiveButton.click();

      await expect(scope.ui.projects.cards).not.toHaveClass(/is-archived/);
    });
  });

  test('deletes the project', async () => {
    await test.step('asks for the confirmation', async () => {
      await scope.ui.projects.deleteButton.click();

      await expect(scope.ui.confirm.root).toBeVisible();
      await expect(scope.ui.confirm.acknowledge).not.toBeChecked();
    });

    await test.step('acknowledges and confirms the deletion', async () => {
      await scope.ui.confirm.acknowledge.check();
      await scope.ui.confirm.accept.click();
    });

    await test.step('shows an empty list again', async () => {
      await expect(scope.ui.confirm.root).toBeHidden();
      await expect(scope.ui.projects.empty).toBeVisible();
    });
  });
});
