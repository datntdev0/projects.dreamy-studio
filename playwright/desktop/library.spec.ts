import { expect, test } from '@playwright/test';

import { LIBRARY_IMAGE } from '../scripts/image.ts';
import { useAppScope } from '../scripts/session.ts';

const COLLECTION_NAME = 'Forest';
const COLLECTION_RENAMED = 'Woods';
const IMAGE_RENAMED = 'cover.png';
const PROMPT_NAME = 'Forest intro';
const PROMPT_TEXT = 'Describe a {{mood}} forest at dawn';
const STARTUP_TIMEOUT_MS = 90_000;

test.describe('Library journey', () => {
  const scope = useAppScope();

  test('opens the library of an empty workspace', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('library');
    });

    await test.step('lists no collection and no asset yet', async () => {
      await scope.ui.library.railItem.click();

      await expect(scope.ui.library.explorer).toBeVisible();
      await expect(scope.ui.library.collectionEmpty).toBeVisible();
      await expect(scope.ui.library.imagesCount).toHaveText('0');
      await expect(scope.ui.library.promptsCount).toHaveText('0');
    });
  });

  test('creates a collection and renames it', async () => {
    await test.step('creates it from the explorer', async () => {
      await scope.ui.library.collectionCreate.click();
      await scope.ui.library.collectionInput.fill(COLLECTION_NAME);
      await scope.ui.library.collectionInput.press('Enter');

      await expect(scope.ui.library.collectionNames).toHaveText(COLLECTION_NAME);
      await expect(scope.ui.library.collectionEmpty).toBeHidden();
    });

    await test.step('renames it from the inspector', async () => {
      await scope.ui.library.collectionNode(COLLECTION_NAME).click();
      await expect(scope.ui.library.collectionPanelName).toHaveValue(COLLECTION_NAME);
      await scope.ui.library.collectionPanelName.fill(COLLECTION_RENAMED);
      await scope.ui.library.collectionPanelName.press('Enter');

      await expect(scope.ui.library.collectionNames).toHaveText(COLLECTION_RENAMED);
    });
  });

  test('uploads an image into the collection', async () => {
    const file = await scope.writeLibraryImage();

    await test.step('opens the images and the upload dialog', async () => {
      await scope.ui.library.imagesNode.click();
      await scope.ui.libraryImages.emptyUpload.click();

      await expect(scope.ui.libraryUpload.root).toBeVisible();
    });

    await test.step('picks the image file', async () => {
      await scope.imagePicker.answer([file]);
      await scope.ui.libraryUpload.pick.click();

      await expect(scope.ui.libraryUpload.fileNames).toHaveText(LIBRARY_IMAGE.fileName);
      await expect(scope.ui.libraryUpload.submit).toBeDisabled();
    });

    await test.step('fills the rights, collection and tags', async () => {
      await scope.ui.libraryUpload.rightsTrigger.click();
      await scope.ui.libraryUpload.rightsOption('own').click();
      await scope.ui.libraryUpload.collectionTrigger.click();
      await scope.ui.libraryUpload.collectionOption(COLLECTION_RENAMED).click();
      await scope.ui.libraryUpload.tags.fill('Forest, Mood');

      await expect(scope.ui.libraryUpload.submit).toBeEnabled();
    });

    await test.step('uploads it and lists it in the grid', async () => {
      await scope.ui.libraryUpload.submit.click();

      await expect(scope.ui.libraryUpload.root).toBeHidden();
      await expect(scope.ui.libraryImages.cards).toHaveCount(1);
      await expect(scope.ui.libraryImages.cardNames).toHaveText(LIBRARY_IMAGE.fileName);
      await expect(scope.ui.library.imagesCount).toHaveText('1');
    });
  });

  test('renames and deletes the image', async () => {
    await test.step('selects it and shows its details', async () => {
      await scope.ui.libraryImages.cards.click();

      await expect(scope.ui.libraryImages.nameInput).toHaveValue(LIBRARY_IMAGE.fileName);
      await expect(scope.ui.libraryImages.panelTags).toHaveCount(2);
    });

    await test.step('renames it from the inspector', async () => {
      await scope.ui.libraryImages.nameInput.fill(IMAGE_RENAMED);
      await scope.ui.libraryImages.nameInput.press('Enter');

      await expect(scope.ui.libraryImages.cardNames).toHaveText(IMAGE_RENAMED);
    });

    await test.step('deletes it after the confirmation', async () => {
      await scope.ui.libraryImages.deleteButton.click();
      await scope.ui.confirm.accept.click();

      await expect(scope.ui.confirm.root).toBeHidden();
      await expect(scope.ui.libraryImages.empty).toBeVisible();
      await expect(scope.ui.library.imagesCount).toHaveText('0');
    });
  });

  test('writes a prompt into the collection', async () => {
    await test.step('opens the prompts and the write dialog', async () => {
      await scope.ui.library.promptsNode.click();
      await expect(scope.ui.libraryPrompts.empty).toBeVisible();
      await scope.ui.libraryPrompts.emptyWrite.click();

      await expect(scope.ui.libraryUpload.root).toBeVisible();
    });

    await test.step('fills the name, the text and the details', async () => {
      await scope.ui.libraryUpload.writeName.fill(PROMPT_NAME);
      await scope.ui.libraryUpload.writeText.fill(PROMPT_TEXT);
      await scope.ui.libraryUpload.rightsTrigger.click();
      await scope.ui.libraryUpload.rightsOption('own').click();
      await scope.ui.libraryUpload.collectionTrigger.click();
      await scope.ui.libraryUpload.collectionOption(COLLECTION_RENAMED).click();

      await expect(scope.ui.libraryUpload.writeVariables).toContainText('mood');
    });

    await test.step('saves it and lists it in the collection', async () => {
      await scope.ui.libraryUpload.submit.click();

      await expect(scope.ui.libraryUpload.root).toBeHidden();
      await expect(scope.ui.libraryPrompts.names).toHaveText(PROMPT_NAME);
      await expect(scope.ui.libraryPrompts.collections).toHaveText(COLLECTION_RENAMED);
      await expect(scope.ui.library.promptsCount).toHaveText('1');
    });
  });

  test('deletes the collection and keeps its prompt', async () => {
    await test.step('deletes it after the confirmation', async () => {
      await scope.ui.library.collectionNode(COLLECTION_RENAMED).click();
      await scope.ui.library.collectionDelete.click();
      await scope.ui.confirm.accept.click();

      await expect(scope.ui.confirm.root).toBeHidden();
      await expect(scope.ui.library.collectionEmpty).toBeVisible();
    });

    await test.step('keeps the prompt outside any collection', async () => {
      await scope.ui.library.promptsNode.click();

      await expect(scope.ui.libraryPrompts.names).toHaveText(PROMPT_NAME);
      await expect(scope.ui.libraryPrompts.collections).not.toContainText(COLLECTION_RENAMED);
      await expect(scope.ui.library.promptsCount).toHaveText('1');
    });
  });
});
