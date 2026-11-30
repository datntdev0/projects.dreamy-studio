import type { Page } from 'playwright-core';

import type { CancelToken } from '../cancel.js';
import { providerChanged } from '../errors.js';
import { readRpc, waitForOptionalRpc, waitForRpc } from '../rpc/network.js';
import { optionalArrayAt, optionalStringAt, stringAt } from '../rpc/wrb.js';
import { promptBox } from './chat.js';
import { gotoFlow } from './navigation.js';
import { FLOW_HOME, projectIdFromUrl, projectUrl } from './urls.js';

const RPC_TIMEOUT = 30_000;

export async function ensureProject(
  page: Page,
  title: string,
  knownProjectId: string | null,
  token: CancelToken,
): Promise<string> {
  if (knownProjectId && (await token.guard(openKnownProject(page, knownProjectId, title)))) {
    return knownProjectId;
  }
  const existing = await token.guard(findProjectByTitle(page, title));
  if (existing) {
    await token.guard(openProject(page, existing));
    return existing;
  }
  return token.guard(createProject(page, title));
}

async function openKnownProject(page: Page, projectId: string, title: string): Promise<boolean> {
  const info = waitForOptionalRpc(page, 'ngNC2', RPC_TIMEOUT);
  await gotoFlow(page, projectUrl(projectId));
  const response = await info;
  if (!response || projectIdFromUrl(page.url()) !== projectId) {
    return false;
  }
  const payload = await readRpc(response, 'ngNC2').catch(returnUndefined);
  if (optionalStringAt(payload, [1, 0]) !== title) {
    return false;
  }
  await promptBox(page).waitFor();
  return true;
}

async function findProjectByTitle(page: Page, title: string): Promise<string | null> {
  const listing = waitForRpc(page, 'UpteDb', RPC_TIMEOUT);
  await gotoFlow(page, FLOW_HOME);
  const payload = await readRpc(await listing, 'UpteDb');
  for (const entry of optionalArrayAt(payload, [0])) {
    if (optionalStringAt(entry, [1, 0]) === title) {
      return stringAt(entry, [0], 'UpteDb project id');
    }
  }
  return null;
}

async function openProject(page: Page, projectId: string): Promise<void> {
  await gotoFlow(page, projectUrl(projectId));
  await promptBox(page).waitFor();
}

async function createProject(page: Page, title: string): Promise<string> {
  const created = waitForRpc(page, 'jHPbke', RPC_TIMEOUT);
  await page.getByRole('button', { name: 'New project' }).click();
  const projectId = stringAt(await readRpc(await created, 'jHPbke'), [0], 'jHPbke project id');
  await page.waitForURL(projectUrl(projectId));
  await renameProject(page, title);
  await promptBox(page).waitFor();
  return projectId;
}

async function renameProject(page: Page, title: string): Promise<void> {
  const renamed = waitForRpc(page, 'o8DA4', RPC_TIMEOUT);
  const titleBox = page.getByRole('textbox', { name: 'Editable text' });
  await titleBox.click();
  await titleBox.fill(title);
  await titleBox.press('Enter');
  const saved = stringAt(await readRpc(await renamed, 'o8DA4'), [0], 'o8DA4 title');
  if (saved !== title) {
    throw providerChanged('Project rename was not saved');
  }
}

function returnUndefined(): undefined {
  return undefined;
}
