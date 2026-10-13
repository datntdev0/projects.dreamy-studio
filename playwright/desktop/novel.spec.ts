import { expect, test } from '@playwright/test';

import { NOVEL_PACKAGE } from '../scripts/package.ts';
import { useAppScope } from '../scripts/session.ts';

const { displayName, english, original, vietnamese } = NOVEL_PACKAGE;

const EDIT_SUFFIX = ' edited';
const STARTUP_TIMEOUT_MS = 90_000;

test.describe('Novel journey', () => {
  const scope = useAppScope();

  test('opens an empty workspace', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('novels');
    });

    await test.step('lists no novel yet', async () => {
      await scope.ui.novels.railItem.click();
      await scope.ui.titlebar.viewMenu.click();
      await scope.ui.titlebar.toggleExplorerItem.click();

      await expect(scope.ui.novels.root).toBeVisible();
      await expect(scope.ui.novels.empty).toBeVisible();
    });
  });

  test('imports a novel package', async () => {
    const file = await scope.writeNovelPackage();

    await test.step('picks the package file', async () => {
      await scope.ui.novels.importButton.click();
      await scope.packagePicker.answer(file);
      await scope.ui.novelImport.pick.click();

      await expect(scope.ui.novelImport.fileName).toHaveText('novel.dsnovel');
    });

    await test.step('checks the package', async () => {
      await scope.ui.novelImport.check.click();

      await expect(scope.ui.novelImport.resultOk).toBeVisible();
    });

    await test.step('submits the details read from the package', async () => {
      await scope.ui.novelImport.next.click();
      await expect(scope.ui.novelImport.title).toHaveValue(original.novelTitle);
      await expect(scope.ui.novelImport.display).toHaveValue(displayName);
      await scope.ui.novelImport.submit.click();
    });

    await test.step('shows the imported novel in the list', async () => {
      await expect(scope.ui.novelImport.root).toBeHidden();
      await expect(scope.ui.novels.cards).toHaveCount(1);
      await expect(scope.ui.novels.cards).toContainText(displayName);
    });
  });

  test('opens the imported novel', async () => {
    await test.step('opens the novel from the list', async () => {
      await scope.ui.novels.cards.dblclick();
    });

    await test.step('shows the chapter of the package', async () => {
      await expect(scope.ui.novel.tab).toContainText(displayName);
      await expect(scope.ui.novel.chapterRows).toHaveCount(1);
      await expect(scope.ui.novel.chapterTitles).toHaveText(original.chapterTitle);
    });
  });

  test('adds a chapter after the first one', async () => {
    await test.step('hides the inspector that covers the editor', async () => {
      await scope.ui.titlebar.viewMenu.click();
      await scope.ui.titlebar.toggleInspectorItem.click();
    });

    await test.step('adds it from the row menu', async () => {
      await scope.ui.novel.rowMenuButton.click();
      await scope.ui.novel.menuAction('add').click();
    });

    await test.step('lists the new chapter second', async () => {
      await expect(scope.ui.novel.chapterRows).toHaveCount(2);
      await expect(scope.ui.novel.chapterTitles.nth(1)).toHaveText('Chapter 2');
    });
  });

  test('edits a chapter in write mode', async () => {
    await test.step('opens the first chapter in the reader', async () => {
      await scope.ui.novel.chapterTitles.first().click();

      await expect(scope.ui.novel.readerParagraphs).toContainText(original.chapterContent);
    });

    await test.step('types in the writer and waits for the autosave', async () => {
      await scope.ui.novel.writeModeButton.click();
      await scope.ui.novel.writer.press('Control+End');
      await scope.ui.novel.writer.pressSequentially(EDIT_SUFFIX);

      await expect(scope.ui.novel.writeState).toHaveAttribute('data-state', 'saved');
    });

    await test.step('reads the saved text back', async () => {
      await scope.ui.novel.readModeButton.click();

      await expect(scope.ui.novel.readerParagraphs).toContainText(
        `${original.chapterContent}${EDIT_SUFFIX}`,
      );
    });
  });

  test('reads the original, English and Vietnamese', async () => {
    await test.step('shows the original chapter', async () => {
      await expect(scope.ui.novel.readerTitle).toHaveText(original.chapterTitle);
      await expect(scope.ui.novel.readerParagraphs).toContainText(original.chapterContent);
    });

    await test.step('switches to the English translation', async () => {
      await scope.ui.novel.langPicker.click();
      await scope.ui.novel.langOption('EN').click();

      await expect(scope.ui.novel.readerTitle).toHaveText(english.chapterTitle);
      await expect(scope.ui.novel.readerTranslatedParagraphs).toContainText(english.chapterContent);
    });

    await test.step('switches to the Vietnamese translation', async () => {
      await scope.ui.novel.langPicker.click();
      await scope.ui.novel.langOption('VI').click();

      await expect(scope.ui.novel.readerTitle).toHaveText(vietnamese.chapterTitle);
      await expect(scope.ui.novel.readerTranslatedParagraphs).toContainText(
        vietnamese.chapterContent,
      );
    });

    await test.step('switches back to the original text', async () => {
      await scope.ui.novel.langPicker.click();
      await scope.ui.novel.langOption('src').click();

      await expect(scope.ui.novel.readerTitle).toHaveText(original.chapterTitle);
    });
  });

  test('searches Chinese and English text', async () => {
    await test.step('shows the inspector and opens the search panel', async () => {
      await scope.ui.titlebar.viewMenu.click();
      await scope.ui.titlebar.toggleInspectorItem.click();
      await scope.ui.novelSearch.tab.click();
    });

    await test.step('finds the Chinese paragraph', async () => {
      await scope.ui.novelSearch.input.fill('内容');

      await expect(scope.ui.novelSearch.hits).toHaveCount(1);
      await expect(scope.ui.novelSearch.hits).toContainText(original.chapterContent);
    });

    await test.step('finds the English paragraph', async () => {
      await scope.ui.novelSearch.input.fill('chapter 1 content');

      await expect(scope.ui.novelSearch.hits).toHaveCount(1);
      await expect(scope.ui.novelSearch.hits).toContainText(english.chapterContent);
    });
  });

  test('deletes the novel', async () => {
    await test.step('returns to the list with the novel selected', async () => {
      await scope.ui.novels.tab.click();

      await expect(scope.ui.novels.cards).toHaveCount(1);
      await expect(scope.ui.novels.deleteButton).toBeVisible();
    });

    await test.step('confirms the deletion', async () => {
      await scope.ui.novels.deleteButton.click();
      await scope.ui.confirm.accept.click();
    });

    await test.step('shows an empty list and closes the novel tab', async () => {
      await expect(scope.ui.confirm.root).toBeHidden();
      await expect(scope.ui.novels.empty).toBeVisible();
      await expect(scope.ui.novel.tab).toBeHidden();
    });
  });
});
