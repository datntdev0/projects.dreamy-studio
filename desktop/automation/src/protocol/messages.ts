import type { ErrorCode } from '../errors.js';

export interface WorkerRequest {
  id: number;
  op: string;
  args: Record<string, unknown>;
}

export type LogLevel = 'info' | 'warn' | 'error';

export function emitReady(): void {
  writeMessage({ event: 'ready' });
}

export function emitProgress(id: number, stage: string, progress: number): void {
  writeMessage({ id, event: 'progress', stage, progress });
}

export function emitDone(id: number, result: object): void {
  writeMessage({ id, event: 'done', result });
}

export function emitError(id: number, code: ErrorCode, message: string): void {
  writeMessage({ id, event: 'error', code, message });
}

export function emitLog(level: LogLevel, message: string): void {
  writeMessage({ event: 'log', level, message });
}

function writeMessage(message: object): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}
