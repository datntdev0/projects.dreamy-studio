import { errors } from 'playwright-core';

export type ErrorCode =
  | 'session_expired'
  | 'quota_exceeded'
  | 'policy_rejected'
  | 'needs_consent'
  | 'provider_changed'
  | 'timeout'
  | 'cancelled'
  | 'invalid_request'
  | 'internal';

export class WorkerError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'WorkerError';
  }
}

export function providerChanged(message: string): WorkerError {
  return new WorkerError('provider_changed', message);
}

export function invalidRequest(message: string): WorkerError {
  return new WorkerError('invalid_request', message);
}

export function toWorkerError(error: unknown): WorkerError {
  if (error instanceof WorkerError) {
    return error;
  }
  if (error instanceof errors.TimeoutError) {
    return new WorkerError('timeout', describeTimeout(error.message));
  }
  if (error instanceof Error) {
    return new WorkerError('internal', firstLine(error.message));
  }
  return new WorkerError('internal', String(error));
}

function describeTimeout(message: string): string {
  const target = /waiting for (.+)/.exec(message)?.[1]?.trim();
  return target ? `${firstLine(message)} Waiting for ${target}` : firstLine(message);
}

export function firstLine(text: string): string {
  return text.split('\n', 1)[0]?.trim() ?? '';
}
