import { expect, test } from '@playwright/test';

import { NOVEL_PACKAGE } from '../scripts/package.ts';
import { useAppScope } from '../scripts/session.ts';

const { displayName } = NOVEL_PACKAGE;

const CHAPTER_PROMPT = 'Write the audiobook script for chapter 1';
const PROJECT_NAME = 'Harbor assistant';
const STARTUP_TIMEOUT_MS = 90_000;

test.describe('Assistant journey', () => {
  const scope = useAppScope();

  test('opens the scripting module of a new project', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('assistant');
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

      await expect(scope.ui.scripting.root).toBeVisible();
      await expect(scope.ui.assistant.aiChoice).toBeVisible();
    });
  });

  test('opens the assistant from the chapter script', async () => {
    await test.step('chooses to write the chapter with the assistant', async () => {
      await scope.ui.assistant.aiChoice.click();

      await expect(scope.ui.assistant.start).toBeVisible();
      await expect(scope.ui.assistant.panel).toHaveAttribute('data-view', 'start');
    });

    await test.step('prefills the prompt of the chapter', async () => {
      await expect(scope.ui.assistant.composerField).toHaveValue(new RegExp(CHAPTER_PROMPT));
      await expect(scope.ui.assistant.send).toBeEnabled();
    });

    await test.step('has no earlier conversation yet', async () => {
      await expect(scope.ui.assistant.recent).toBeHidden();
    });
  });
});
