import { WorkerError } from './errors.js';

export class CancelToken {
  private cancelled = false;
  private rejectCancellation: ((reason: WorkerError) => void) | undefined;
  private readonly cancellation: Promise<never>;

  constructor() {
    this.cancellation = new Promise<never>(this.captureReject.bind(this));
    this.cancellation.catch(ignoreRejection);
  }

  get isCancelled(): boolean {
    return this.cancelled;
  }

  cancel(): void {
    if (this.cancelled) {
      return;
    }
    this.cancelled = true;
    this.rejectCancellation?.(cancelledError());
  }

  throwIfCancelled(): void {
    if (this.cancelled) {
      throw cancelledError();
    }
  }

  guard<T>(work: Promise<T>): Promise<T> {
    work.catch(ignoreRejection);
    this.throwIfCancelled();
    return Promise.race([work, this.cancellation]);
  }

  private captureReject(_resolve: unknown, reject: (reason: WorkerError) => void): void {
    this.rejectCancellation = reject;
  }
}

export function ignoreRejection(): void {}

export function returnNull(): null {
  return null;
}

function cancelledError(): WorkerError {
  return new WorkerError('cancelled', 'Operation cancelled');
}
