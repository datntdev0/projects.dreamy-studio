import { expect, test } from '@playwright/test';

import { useAppScope } from '../scripts/session.ts';
import { ANALYSIS_STORY } from '../scripts/story.ts';

const { entities, names, paragraphs } = ANALYSIS_STORY;

const ANALYSIS_TIMEOUT_MS = 60_000;
const DUPLICATE_RULE = 'entity_duplicate';
const SOURCE_LANG = 'src';
const STARTUP_TIMEOUT_MS = 90_000;

test.describe('Analysis journey', () => {
  const scope = useAppScope();

  test('enters a workspace and imports the novel', async () => {
    test.setTimeout(STARTUP_TIMEOUT_MS * 2);

    await test.step('goes through setup and picks a workspace', async () => {
      await scope.enterWorkspace('novels');
    });

    await scope.importNovel(paragraphs);
    await scope.openNovel();
  });

  test('sets up the mock knowledge agent', async () => {
    await scope.setUpMockAgent('knowledge');
  });

  test('opens the knowledge of the novel', async () => {
    await scope.hideInspector();

    await test.step('opens it from the explorer', async () => {
      await scope.ui.novelKnowledge.explorerItem.click();

      await expect(scope.ui.novelKnowledge.root).toBeVisible();
    });

    await test.step('shows nothing analyzed yet', async () => {
      await expect(scope.ui.novelKnowledge.empty).toBeVisible();
    });

    await test.step('reads the original text', async () => {
      await scope.ui.novelKnowledge.langPicker.click();
      await scope.ui.novelKnowledge.langOption(SOURCE_LANG).click();

      await expect(scope.ui.novelKnowledge.empty).toBeVisible();
    });
  });

  test('analyzes the chapter with the agent', async () => {
    await test.step('opens the analysis dialog with a ready agent', async () => {
      await scope.ui.novelKnowledge.analyzeButton.click();

      await expect(scope.ui.novelAnalyze.root).toBeVisible();
      await expect(scope.ui.novelAnalyze.provider).toHaveAttribute('data-state', 'ready');
    });

    await test.step('picks the original text and the missing chapters', async () => {
      await scope.ui.novelAnalyze.langPicker.click();
      await scope.ui.novelAnalyze.langOption(SOURCE_LANG).click();
      await scope.ui.novelAnalyze.mode('missing').click();

      await expect(scope.ui.novelAnalyze.runSummary).toContainText('1 chapters');
    });

    await test.step('starts the analysis', async () => {
      await scope.ui.novelAnalyze.start.click();

      await expect(scope.ui.novelAnalyze.root).toBeHidden();
    });
  });

  test('lists the entities found by the agent', async () => {
    await test.step('shows every entity in the list', async () => {
      await scope.ui.novelKnowledge.tab('list').click();

      await expect(scope.ui.novelKnowledge.listRows).toHaveCount(names.length, {
        timeout: ANALYSIS_TIMEOUT_MS,
      });
      for (const name of names) {
        await expect(scope.ui.novelKnowledge.listRow(name)).toBeVisible();
      }
    });

    await test.step('counts the entities', async () => {
      await expect(scope.ui.novelKnowledge.listCount).toContainText(`${names.length}`);
    });

    await test.step('flags the duplicate pair for review', async () => {
      await expect(scope.ui.novelKnowledge.reviewCount).toHaveText('1');
      await scope.ui.novelKnowledge.tab('review').click();

      await expect(scope.ui.novelKnowledge.reviewIssues).toHaveCount(1);
      await expect(scope.ui.novelKnowledge.reviewIssue(DUPLICATE_RULE)).toContainText(
        entities.duplicate.dropped,
      );
    });
  });

  test('resolves the duplicate entity issue', async () => {
    await test.step('merges the duplicate pair', async () => {
      await expect(scope.ui.novelKnowledge.reviewMerge).toContainText(
        `Merge “${entities.duplicate.dropped}” into “${entities.duplicate.kept}”`,
      );
      await scope.ui.novelKnowledge.reviewMerge.click();

      await expect(scope.ui.novelKnowledge.reviewEmpty).toBeVisible();
      await expect(scope.ui.novelKnowledge.reviewIssues).toHaveCount(0);
    });

    await test.step('keeps one entity of the pair in the list', async () => {
      await scope.ui.novelKnowledge.tab('list').click();

      await expect(scope.ui.novelKnowledge.listRows).toHaveCount(names.length - 1);
      await expect(scope.ui.novelKnowledge.listRow(entities.duplicate.dropped)).toHaveCount(0);
      await expect(scope.ui.novelKnowledge.listRow(entities.duplicate.kept)).toBeVisible();
    });
  });

  test('renames an entity in the editor', async () => {
    await test.step('opens the editor from the row menu', async () => {
      await scope.ui.novelKnowledge.rowMenu(entities.renamed.from).click();
      await scope.ui.novelKnowledge.menuAction('edit').click();

      await expect(scope.ui.novelEditor.root).toBeVisible();
      await expect(scope.ui.novelEditor.nameInput).toHaveValue(entities.renamed.from);
    });

    await test.step('types the new name and confirms', async () => {
      await scope.ui.novelEditor.nameInput.fill(entities.renamed.to);
      await scope.ui.novelEditor.nameInput.blur();
      await expect(scope.ui.novelEditor.confirm).toBeEnabled();
      await scope.ui.novelEditor.confirm.click();

      await expect(scope.ui.novelEditor.root).toBeHidden();
    });

    await test.step('lists the entity under its new name', async () => {
      await expect(scope.ui.novelKnowledge.listRows).toHaveCount(names.length - 1);
      await expect(scope.ui.novelKnowledge.listRow(entities.renamed.to)).toBeVisible();
      await expect(scope.ui.novelKnowledge.listRow(entities.renamed.from)).toHaveCount(0);
    });
  });

  test('merges two entities from the row menu', async () => {
    await test.step('opens the merge editor from the row menu', async () => {
      await scope.ui.novelKnowledge.rowMenu(entities.merged.dropped).click();
      await scope.ui.novelKnowledge.menuAction('merge').click();

      await expect(scope.ui.novelEditor.root).toBeVisible();
    });

    await test.step('picks the second entity and the one to keep', async () => {
      await scope.ui.novelEditor.select(entities.merged.kept).check();
      await scope.ui.novelEditor.merge.click();
      await scope.ui.novelEditor.mergeTarget.click();
      await scope.ui.novelEditor.mergeTargetOption(entities.merged.kept).click();
      await scope.ui.novelEditor.mergeApply.click();
    });

    await test.step('confirms the merge', async () => {
      await expect(scope.ui.novelEditor.confirm).toBeEnabled();
      await scope.ui.novelEditor.confirm.click();

      await expect(scope.ui.novelEditor.root).toBeHidden();
    });

    await test.step('lists only the kept entity', async () => {
      await expect(scope.ui.novelKnowledge.listRows).toHaveCount(names.length - 2);
      await expect(scope.ui.novelKnowledge.listRow(entities.merged.kept)).toBeVisible();
      await expect(scope.ui.novelKnowledge.listRow(entities.merged.dropped)).toHaveCount(0);
    });
  });

  test('deletes an entity after confirming', async () => {
    await test.step('asks for the deletion from the row menu', async () => {
      await scope.ui.novelKnowledge.rowMenu(entities.deleted).click();
      await scope.ui.novelKnowledge.menuAction('delete').click();

      await expect(scope.ui.confirm.root).toBeVisible();
    });

    await test.step('confirms the deletion', async () => {
      await scope.ui.confirm.accept.click();

      await expect(scope.ui.confirm.root).toBeHidden();
    });

    await test.step('lists the remaining entities', async () => {
      await expect(scope.ui.novelKnowledge.listRows).toHaveCount(names.length - 3);
      await expect(scope.ui.novelKnowledge.listRow(entities.deleted)).toHaveCount(0);
      await expect(scope.ui.novelKnowledge.listRow(entities.renamed.to)).toBeVisible();
      await expect(scope.ui.novelKnowledge.listRow(entities.merged.kept)).toBeVisible();
      await expect(scope.ui.novelKnowledge.listRow(entities.duplicate.kept)).toBeVisible();
    });
  });
});
