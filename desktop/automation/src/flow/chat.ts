import { basename } from 'node:path';

import type { Locator, Page, Response } from 'playwright-core';

import { type CancelToken, ignoreRejection } from '../cancel.js';
import { readRpc, waitForOptionalRpc, waitForRpc } from '../rpc/network.js';
import { lastAgentMessage, replyError } from './agent-reply.js';
import { type GeneratedMedia, parseGeneratedMedia, parseUploadedMediaId } from './media.js';
import type { Aspect } from './models.js';

const UPLOAD_TIMEOUT = 120_000;
const GENERATION_TIMEOUT = 180_000;
const PICKER_TIMEOUT = 5_000;
const SEARCH_TIMEOUT = 5_000;

type UploadSignal = 'uploaded' | 'consent';
type IngredientSignal = 'attached' | 'picker';

export type AttachSource = 'library' | 'upload';

export function promptBox(page: Page) {
  return page.getByRole('textbox', { name: 'What do you want to create?' });
}

export async function startNewSession(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Open session history' }).click();
  await page.getByRole('button', { name: 'Create new session' }).click();
  await promptBox(page).waitFor();
}

export async function attachImage(
  page: Page,
  path: string,
  token: CancelToken,
): Promise<AttachSource> {
  const chips = ingredientChips(page);
  const chip = chips.nth(await token.guard(chips.count()));
  const fileName = basename(path);
  await token.guard(openIngredientPicker(page));
  if (await token.guard(attachFromLibrary(page, fileName, chip))) {
    return 'library';
  }
  const uploaded = waitForRpc(page, 'maseQ', UPLOAD_TIMEOUT);
  await token.guard(chooseFile(page, path));
  if ((await token.guard(waitForUploadOrConsent(page, uploaded))) === 'consent') {
    await token.guard(page.getByRole('button', { name: 'I agree' }).click());
  }
  parseUploadedMediaId(await readRpc(await token.guard(uploaded), 'maseQ'));
  await token.guard(ensureIngredient(page, fileName, chip));
  return 'upload';
}

export async function generate(
  page: Page,
  prompt: string,
  aspect: Aspect,
  projectId: string,
  token: CancelToken,
): Promise<GeneratedMedia> {
  const deadline = Date.now() + GENERATION_TIMEOUT;
  const first = waitForOptionalRpc(page, 'bOKtO', GENERATION_TIMEOUT);
  await token.guard(submitPrompt(page, instructionFor(prompt, aspect)));
  let response = await token.guard(first);
  while (response) {
    const media = parseGeneratedMedia(await readRpc(response, 'bOKtO'));
    if (media.projectId === projectId) {
      return media;
    }
    response = await token.guard(waitForOptionalRpc(page, 'bOKtO', remaining(deadline)));
  }
  throw replyError(await token.guard(lastAgentMessage(page)));
}

async function openIngredientPicker(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Add ingredients to the prompt box' }).click();
  await searchBox(page).waitFor();
}

async function attachFromLibrary(page: Page, fileName: string, chip: Locator): Promise<boolean> {
  await searchBox(page).fill(fileName);
  const option = assetOption(page, fileName);
  const found = await option.waitFor({ timeout: SEARCH_TIMEOUT }).then(returnTrue, returnFalse);
  if (!found) {
    await searchBox(page).fill('');
    return false;
  }
  await ensureIngredient(page, fileName, chip);
  return true;
}

function searchBox(page: Page): Locator {
  return page.getByRole('textbox', { name: 'Search assets' });
}

function assetOption(page: Page, fileName: string): Locator {
  return page.getByRole('option', { name: `${fileName} Image`, exact: true }).first();
}

async function chooseFile(page: Page, path: string): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload media' }).click();
  await (await chooser).setFiles(path);
}

function waitForUploadOrConsent(page: Page, uploaded: Promise<Response>): Promise<UploadSignal> {
  const consent = page
    .getByRole('button', { name: 'I agree' })
    .waitFor({ timeout: UPLOAD_TIMEOUT })
    .then(consentSignal, uploadedSignal);
  return Promise.race([uploaded.then(uploadedSignal), consent]);
}

async function ensureIngredient(page: Page, fileName: string, chip: Locator): Promise<void> {
  const option = assetOption(page, fileName);
  const addButton = page.getByRole('button', { name: 'Add to prompt' });
  if ((await waitForChipOr(chip, option)) === 'picker') {
    await option.click({ timeout: PICKER_TIMEOUT }).catch(ignoreRejection);
    await chip.waitFor({ timeout: PICKER_TIMEOUT }).catch(ignoreRejection);
    if (!(await chip.isVisible()) && (await addButton.isVisible())) {
      await addButton.click();
    }
  }
  await chip.waitFor();
}

function waitForChipOr(chip: Locator, pickerControl: Locator): Promise<IngredientSignal> {
  return Promise.race([
    chip.waitFor().then(attachedSignal),
    pickerControl.waitFor().then(pickerSignal, attachedSignal),
  ]);
}

function ingredientChips(page: Page): Locator {
  return page.getByRole('button', { name: 'Ingredient', exact: true });
}

function instructionFor(prompt: string, aspect: Aspect): string {
  return `Generate 1 image in ${aspect} aspect ratio with exactly this prompt, no changes: ${prompt}`;
}

async function submitPrompt(page: Page, instruction: string): Promise<void> {
  const box = promptBox(page);
  await box.click();
  await box.fill(instruction);
  await page.getByRole('button', { name: 'Start generation' }).click();
}

function remaining(deadline: number): number {
  return Math.max(deadline - Date.now(), 1);
}

function consentSignal(): UploadSignal {
  return 'consent';
}

function uploadedSignal(): UploadSignal {
  return 'uploaded';
}

function attachedSignal(): IngredientSignal {
  return 'attached';
}

function pickerSignal(): IngredientSignal {
  return 'picker';
}

function returnTrue(): boolean {
  return true;
}

function returnFalse(): boolean {
  return false;
}
