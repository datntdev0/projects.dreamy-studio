import { createInterface } from 'node:readline';

import { invalidRequest } from '../errors.js';
import type { WorkerRequest } from './messages.js';

export function readLines(onLine: (line: string) => void, onEnd: () => void): void {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on('line', onLine);
  lines.on('close', onEnd);
}

export function parseRequest(line: string): WorkerRequest {
  const value: unknown = JSON.parse(line);
  if (!isRecord(value) || typeof value['id'] !== 'number' || typeof value['op'] !== 'string') {
    throw invalidRequest('Request must contain numeric "id" and string "op"');
  }
  const args = value['args'] ?? {};
  if (!isRecord(args)) {
    throw invalidRequest('Request "args" must be an object');
  }
  return { id: value['id'], op: value['op'], args };
}

export function readRequestId(line: string): number | null {
  try {
    const value: unknown = JSON.parse(line);
    return isRecord(value) && typeof value['id'] === 'number' ? value['id'] : null;
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
