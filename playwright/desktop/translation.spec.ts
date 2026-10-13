import { expect, test } from '@playwright/test';

import { NOVEL_PACKAGE } from '../scripts/package.ts';
import { useAppScope } from '../scripts/session.ts';

const { english, original, vietnamese } = NOVEL_PACKAGE;

const DICTIONARY_DST = 'First chapter';
const DICTIONARY_SRC = '第一章';
const GUIDELINE = 'Keep a calm literary tone.';
const MOCK_TEXT = `Mock: ${original.chapterContent}`;
const STARTUP_TIMEOUT_MS = 90_000;
const TRANSLATION_TIMEOUT_MS = 60_000;

test.describe('Translation journey', () => {
  const scope = useAppScope();

  test('enters a workspace and imports the novel', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('novels');
    });

    await scope.importNovel();
    await scope.openNovel();
  });

  test('sets up the mock translation agent', async () => {
    await scope.setUpMockAgent('translation');
  });

  test('opens the translation of the novel', async () => {
    await scope.hideInspector();

    await test.step('opens it from the explorer', async () => {
      await scope.ui.novelTranslation.explorerItem.click();

      await expect(scope.ui.novelTranslation.root).toBeVisible();
    });

    await test.step('starts on the dictionary step', async () => {
      await expect(scope.ui.novelTranslation.step('dict')).toHaveAttribute('aria-current', 'true');
      await expect(scope.ui.novelTranslation.step('trans')).toContainText('1/1 chapters');
    });
  });

  test('adds a dictionary entry and a guideline', async () => {
    await test.step('adds the entry taken from the original text', async () => {
      await scope.ui.novelTranslation.dictNew.click();
      await scope.ui.novelTranslation.dictDraftSrc.fill(DICTIONARY_SRC);
      await scope.ui.novelTranslation.dictDraftDst.fill(DICTIONARY_DST);
      await scope.ui.novelTranslation.dictAdd.click();

      await expect(scope.ui.novelTranslation.dictDraftSrc).toBeHidden();
      await expect(scope.ui.novelTranslation.dictRows).toHaveCount(1);
      await expect(scope.ui.novelTranslation.dictRows).toContainText(DICTIONARY_SRC);
      await expect(scope.ui.novelTranslation.dictRows).toContainText(DICTIONARY_DST);
      await expect(scope.ui.novelTranslation.step('dict')).toContainText('1 entries');
    });

    await test.step('saves the guideline', async () => {
      await scope.ui.novelTranslation.next.click();
      await scope.ui.novelTranslation.guidePrompt.fill(GUIDELINE);
      await scope.ui.novelTranslation.guideSave.click();

      await expect(scope.ui.novelTranslation.step('guide')).toContainText('Written');
    });
  });

  test('translates the chapter with the agent', async () => {
    await test.step('lists the chapter with its old translation', async () => {
      await scope.ui.novelTranslation.next.click();

      await expect(scope.ui.novelTranslation.pipelineRows).toHaveCount(1);
      await expect(scope.ui.novelTranslation.pipelineStatuses).toHaveText('Translated');
    });

    await test.step('opens the run dialog with a ready agent', async () => {
      await scope.ui.novelTranslation.pipelineStart.click();

      await expect(scope.ui.novelTranslate.root).toBeVisible();
      await expect(scope.ui.novelTranslate.provider).toHaveAttribute('data-state', 'ready');
    });

    await test.step('picks every chapter and overwrites it', async () => {
      await scope.ui.novelTranslate.mode('all').click();
      await scope.ui.novelTranslate.overwrite.check();

      await expect(scope.ui.novelTranslate.runSummary).toContainText('1 chapters');
    });

    await test.step('starts the run', async () => {
      await scope.ui.novelTranslate.start.click();

      await expect(scope.ui.novelTranslate.root).toBeHidden();
    });
  });

  test('reviews the translated result', async () => {
    await test.step('opens the result step', async () => {
      await scope.ui.novelTranslation.next.click();

      await expect(scope.ui.novelTranslation.resultPairs).toHaveCount(1);
    });

    await test.step('shows the text returned by the agent', async () => {
      await expect(scope.ui.novelTranslation.resultTexts).toHaveText(MOCK_TEXT, {
        timeout: TRANSLATION_TIMEOUT_MS,
      });
      await expect(scope.ui.novelTranslation.resultPairs).toContainText(original.chapterContent);
      await expect(scope.ui.novelTranslation.resultPairs).not.toContainText(english.chapterContent);
      await expect(scope.ui.novelTranslation.resultPairs).not.toContainText(
        vietnamese.chapterContent,
      );
    });

    await test.step('flags the missed dictionary entry', async () => {
      await expect(scope.ui.novelTranslation.resultWarnings).toHaveCount(1);
    });
  });

  test('resolves the dictionary warning', async () => {
    await test.step('lists the warning in the warnings step', async () => {
      await scope.ui.novelTranslation.next.click();

      await expect(scope.ui.novelTranslation.warnCards).toHaveCount(1);
      await expect(scope.ui.novelTranslation.warnCards).toContainText(DICTIONARY_SRC);
      await expect(scope.ui.novelTranslation.warnCards).toContainText(DICTIONARY_DST);
    });

    await test.step('dismisses the warning', async () => {
      await scope.ui.novelTranslation.warnDismiss.click();

      await expect(scope.ui.novelTranslation.warnCards).toHaveCount(0);
      await expect(scope.ui.novelTranslation.warnEmpty).toBeVisible();
      await expect(scope.ui.novelTranslation.step('warn')).toContainText('None');
    });
  });
});
