import type { Page, Response } from 'playwright-core';

import { ignoreRejection, returnNull } from '../cancel.js';
import { parseWrb } from './wrb.js';

export function waitForRpc(page: Page, rpcId: string, timeout: number): Promise<Response> {
  const response = page.waitForResponse(rpcUrlPattern(rpcId), { timeout });
  response.catch(ignoreRejection);
  return response;
}

export function waitForOptionalRpc(
  page: Page,
  rpcId: string,
  timeout: number,
): Promise<Response | null> {
  return waitForRpc(page, rpcId, timeout).catch(returnNull);
}

export async function readRpc(response: Response, rpcId: string): Promise<unknown> {
  const [payload] = parseWrb(await response.text(), rpcId);
  return payload;
}

function rpcUrlPattern(rpcId: string): RegExp {
  return new RegExp(`/batchexecute[?](.*&)?rpcids=([^&]*,)?${rpcId}(,|&|$)`);
}
