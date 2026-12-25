import type { Locator, Page } from '@playwright/test';

export type TranslationStep = 'guide' | 'result' | 'trans' | 'warn';

export class NovelTranslationPage {
  constructor(private readonly page: Page) {}

  get dictAdd(): Locator {
    return this.page.getByTestId('novel-dictionary-add');
  }

  get dictDraftDst(): Locator {
    return this.page.getByTestId('novel-dictionary-draft-dst');
  }

  get dictDraftSrc(): Locator {
    return this.page.getByTestId('novel-dictionary-draft-src');
  }

  get dictExplorerItem(): Locator {
    return this.page.getByTestId('novel-explorer-dictionary');
  }

  get dictNew(): Locator {
    return this.page.getByTestId('novel-dictionary-new');
  }

  get dictRows(): Locator {
    return this.page.getByTestId('novel-dictionary-row');
  }

  get explorerItem(): Locator {
    return this.page.getByTestId('novel-explorer-translation');
  }

  get guidePrompt(): Locator {
    return this.page.getByTestId('novel-translation-guide-prompt');
  }

  get guideSave(): Locator {
    return this.page.getByTestId('novel-translation-guide-save');
  }

  get next(): Locator {
    return this.page.getByTestId('novel-translation-next');
  }

  get pipelineRows(): Locator {
    return this.page.getByTestId('novel-translation-pipeline-row');
  }

  get pipelineStart(): Locator {
    return this.page.getByTestId('novel-translation-pipeline-start');
  }

  get pipelineStatuses(): Locator {
    return this.page.getByTestId('novel-translation-pipeline-status');
  }

  get previous(): Locator {
    return this.page.getByTestId('novel-translation-prev');
  }

  get resultPairs(): Locator {
    return this.page.getByTestId('novel-translation-result-pair');
  }

  get resultTexts(): Locator {
    return this.page.getByTestId('novel-translation-result-text');
  }

  get resultWarnings(): Locator {
    return this.page.getByTestId('novel-translation-result-warning');
  }

  get root(): Locator {
    return this.page.getByTestId('novel-translation');
  }

  get warnCards(): Locator {
    return this.page.getByTestId('novel-translation-warn-card');
  }

  get warnDismiss(): Locator {
    return this.page.getByTestId('novel-translation-warn-dismiss');
  }

  get warnEmpty(): Locator {
    return this.page.getByTestId('novel-translation-warn-empty');
  }

  step(step: TranslationStep): Locator {
    return this.page.locator(`[data-testid="novel-translation-step"][data-step="${step}"]`);
  }
}
