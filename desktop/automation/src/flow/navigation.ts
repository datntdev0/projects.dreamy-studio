import type { Page } from 'playwright-core';

import { WorkerError } from '../errors.js';
import { isSignInUrl } from './urls.js';

export async function gotoFlow(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  assertSignedIn(page);
}

export function assertSignedIn(page: Page): void {
  if (isSignInUrl(page.url())) {
    throw new WorkerError('session_expired', 'Google sign-in is required');
  }
}
