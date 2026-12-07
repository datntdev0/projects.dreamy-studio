import type { Page } from 'playwright-core';

import { providerChanged } from '../errors.js';
import { type Aspect, type ModelKey, modelLabel } from './models.js';

const SUMMARY_TIMEOUT = 15_000;

export async function applyImageDefaults(
  page: Page,
  model: ModelKey,
  aspect: Aspect,
): Promise<void> {
  const label = modelLabel(model);
  const summary = page.getByRole('button', {
    name: `Image defaults ${label}, ${aspect}, 1 output`,
    exact: true,
  });
  await page.getByRole('button', { name: 'Agent settings' }).click();
  await page.getByRole('button', { name: /^Image defaults/ }).waitFor();
  if (!(await summary.isVisible())) {
    await page.getByRole('button', { name: /^Image defaults/ }).click();
    await page.getByRole('radiogroup', { name: 'Model' }).getByText(label, { exact: true }).click();
    await selectAspect(page, aspect);
    await page.getByRole('radio', { name: 'x1', exact: true }).click();
    await backButton(page).click();
    await summary.waitFor({ timeout: SUMMARY_TIMEOUT }).catch(throwSettingsNotApplied);
  }
  await backButton(page).click();
}

async function selectAspect(page: Page, aspect: Aspect): Promise<void> {
  const picker = page.getByRole('button', { name: `Aspect ratio: ${aspect}`, exact: true });
  if (await picker.isVisible()) {
    return;
  }
  await page.getByRole('button', { name: /^Aspect ratio:/ }).click();
  await page.getByRole('menuitemradio', { name: aspectOption(aspect) }).click();
  await picker.waitFor({ timeout: SUMMARY_TIMEOUT }).catch(throwSettingsNotApplied);
}

function aspectOption(aspect: Aspect): RegExp {
  return new RegExp(`^${aspect}(\\s|$)`);
}

function backButton(page: Page) {
  return page.getByRole('button', { name: 'Back', exact: true });
}

function throwSettingsNotApplied(): never {
  throw providerChanged('Image defaults were not applied');
}
