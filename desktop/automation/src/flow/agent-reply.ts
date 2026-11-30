import type { Page } from 'playwright-core';

import { type ErrorCode, WorkerError } from '../errors.js';

const DISCLAIMER = 'Google Flow can make mistakes';

const REPLY_RULES: readonly [RegExp, ErrorCode][] = [
  [/credit|quota|limit|upgrade|subscription|out of/i, 'quota_exceeded'],
  [
    /polic|guideline|safety|violat|not able to (create|generate)|can(no|')t (create|generate)/i,
    'policy_rejected',
  ],
  [/\?\s*$|confirm|approve|permission|would you like|shall i|should i/i, 'needs_consent'],
];

export async function lastAgentMessage(page: Page): Promise<string> {
  const texts = await page.getByRole('paragraph').allInnerTexts();
  const replies = texts.map(normalizeText).filter(isAgentReply);
  return replies.at(-1) ?? '';
}

export function replyError(reply: string): WorkerError {
  for (const [pattern, code] of REPLY_RULES) {
    if (pattern.test(reply)) {
      return new WorkerError(code, reply);
    }
  }
  const detail = reply ? `: ${reply}` : '';
  return new WorkerError('timeout', `Flow did not return a generated image${detail}`);
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isAgentReply(text: string): boolean {
  return text !== '' && !text.startsWith(DISCLAIMER);
}
