import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { Page } from 'playwright-core';

import { providerChanged } from '../errors.js';

const FULL_SIZE_SUFFIX = '=s0';

export async function downloadImage(page: Page, remoteUrl: string, out: string): Promise<void> {
  const response = await page.request.get(`${remoteUrl}${FULL_SIZE_SUFFIX}`);
  if (!response.ok()) {
    throw providerChanged(`Image download failed with HTTP ${response.status()}`);
  }
  const body = await response.body();
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, body);
}
