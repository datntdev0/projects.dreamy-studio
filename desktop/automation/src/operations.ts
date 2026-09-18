import type { BrowserHost } from './browser.js';
import type { CancelToken } from './cancel.js';
import { invalidRequest } from './errors.js';
import {
  type GenerateContext,
  generateImage,
  type GenerateStage,
  readGenerateImageArgs,
} from './flow/generate.js';
import { checkSession, openSession } from './flow/session.js';
import { optionalBoolean } from './protocol/args.js';
import { emitProgress } from './protocol/messages.js';

const STAGE_PROGRESS: Record<GenerateStage, number> = {
  project: 5,
  settings: 15,
  session: 25,
  upload: 35,
  generating: 50,
  downloading: 90,
};

export const CLOSE_OP = 'session.close';
export const CANCEL_OP = 'cancel';

export async function runOperation(
  host: BrowserHost,
  id: number,
  op: string,
  args: Record<string, unknown>,
  token: CancelToken,
): Promise<object> {
  switch (op) {
    case 'session.open':
      return openSession(host, optionalBoolean(args, 'foreground'), token);
    case 'session.check':
      return checkSession(host, token);
    case CLOSE_OP:
      await host.close();
      return {};
    case 'flow.generateImage':
      return generateImage(host, await readGenerateImageArgs(args), generateContext(id, token));
    default:
      throw invalidRequest(`Unknown op: ${op}`);
  }
}

function generateContext(id: number, token: CancelToken): GenerateContext {
  return { token, progress: reportStage.bind(null, id) };
}

function reportStage(id: number, stage: GenerateStage): void {
  emitProgress(id, stage, STAGE_PROGRESS[stage]);
}
