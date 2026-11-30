import type { Page } from 'playwright-core';

import type { BrowserHost } from '../browser.js';
import type { CancelToken } from '../cancel.js';
import { readRpc, waitForOptionalRpc } from '../rpc/network.js';
import { parseAccount, parseModelEntitlements } from './account.js';
import { FLOW_HOME, isFlowUrl, isSignInUrl, projectIdFromUrl } from './urls.js';

const ACCOUNT_TIMEOUT = 20_000;

export interface SessionStatus {
  signedIn: boolean;
  email: string | null;
  name: string | null;
  paygateTier: string | null;
  models: string[];
}

export async function openSession(
  host: BrowserHost,
  foreground: boolean,
  token: CancelToken,
): Promise<object> {
  const page = await token.guard(host.page());
  if (!isFlowUrl(page.url())) {
    await token.guard(page.goto(FLOW_HOME, { waitUntil: 'domcontentloaded' }));
  }
  if (foreground) {
    await token.guard(host.reveal(page));
  }
  return {};
}

export async function checkSession(host: BrowserHost, token: CancelToken): Promise<SessionStatus> {
  const page = await token.guard(host.page());
  const onProject = projectIdFromUrl(page.url()) !== null;
  const account = waitForOptionalRpc(page, 'o30O0e', ACCOUNT_TIMEOUT);
  const entitlements = waitForOptionalRpc(page, 'yBhWQ', ACCOUNT_TIMEOUT);
  await token.guard(reloadFlow(page, onProject));
  if (isSignInUrl(page.url())) {
    return signedOut();
  }
  const accountResponse = await token.guard(account);
  if (!accountResponse || isSignInUrl(page.url())) {
    return signedOut();
  }
  const { email, name } = parseAccount(await readRpc(accountResponse, 'o30O0e'));
  if (!email) {
    return signedOut();
  }
  const entitlementResponse = onProject ? await token.guard(entitlements) : null;
  const models = entitlementResponse
    ? parseModelEntitlements(await readRpc(entitlementResponse, 'yBhWQ'))
    : [];
  return { signedIn: true, email, name, paygateTier: null, models };
}

async function reloadFlow(page: Page, onProject: boolean): Promise<void> {
  if (onProject) {
    await page.reload({ waitUntil: 'domcontentloaded' });
  } else {
    await page.goto(FLOW_HOME, { waitUntil: 'domcontentloaded' });
  }
}

function signedOut(): SessionStatus {
  return { signedIn: false, email: null, name: null, paygateTier: null, models: [] };
}
