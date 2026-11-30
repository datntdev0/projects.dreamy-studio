import type { BrowserHost } from './browser.js';
import { CancelToken, ignoreRejection } from './cancel.js';
import { toWorkerError } from './errors.js';
import { CANCEL_OP, CLOSE_OP, runOperation } from './operations.js';
import { requireNumber } from './protocol/args.js';
import { emitDone, emitError, emitLog, type WorkerRequest } from './protocol/messages.js';
import { parseRequest, readRequestId } from './protocol/reader.js';

export class Dispatcher {
  private queue: Promise<void> = Promise.resolve();
  private readonly tokens = new Map<number, CancelToken>();

  constructor(
    private readonly host: BrowserHost,
    private readonly exit: () => void,
  ) {}

  handleLine(line: string): void {
    if (line.trim() === '') {
      return;
    }
    try {
      this.accept(parseRequest(line));
    } catch (error) {
      this.reportRejected(line, error);
    }
  }

  async shutdown(): Promise<void> {
    for (const token of this.tokens.values()) {
      token.cancel();
    }
    await this.host.close().catch(ignoreRejection);
    this.exit();
  }

  private accept(request: WorkerRequest): void {
    if (request.op === CANCEL_OP) {
      this.tokens.get(requireNumber(request.args, 'target'))?.cancel();
      return;
    }
    const token = new CancelToken();
    this.tokens.set(request.id, token);
    this.queue = this.queue.then(this.execute.bind(this, request, token));
  }

  private async execute(request: WorkerRequest, token: CancelToken): Promise<void> {
    try {
      token.throwIfCancelled();
      const result = await token.guard(
        runOperation(this.host, request.id, request.op, request.args, token),
      );
      emitDone(request.id, result);
    } catch (error) {
      const failure = toWorkerError(error);
      emitLog('warn', `${request.op} failed: ${failure.code}: ${failure.message}`);
      emitError(request.id, failure.code, failure.message);
    } finally {
      this.tokens.delete(request.id);
    }
    if (request.op === CLOSE_OP) {
      this.exit();
    }
  }

  private reportRejected(line: string, error: unknown): void {
    const failure = toWorkerError(error);
    const id = readRequestId(line);
    if (id === null) {
      emitLog('error', `Rejected malformed request: ${failure.message}`);
      return;
    }
    emitError(id, failure.code === 'internal' ? 'invalid_request' : failure.code, failure.message);
  }
}
