import { providerChanged } from '../errors.js';

const XSSI_PREFIX = ")]}'";

export function parseWrb(body: string, rpcId: string): unknown[] {
  const payloads: unknown[] = [];
  for (const row of readEnvelopeRows(body)) {
    if (row[0] === 'wrb.fr' && row[1] === rpcId) {
      payloads.push(decodePayload(row[2], rpcId));
    }
  }
  if (payloads.length === 0) {
    throw providerChanged(`${rpcId} response has no wrb.fr row`);
  }
  return payloads;
}

export function fieldAt(value: unknown, path: readonly number[]): unknown {
  let current = value;
  for (const index of path) {
    if (!Array.isArray(current)) {
      return undefined;
    }
    current = current[index];
  }
  return current;
}

export function stringAt(value: unknown, path: readonly number[], label: string): string {
  const field = fieldAt(value, path);
  if (typeof field !== 'string') {
    throw shapeMismatch(label, path);
  }
  return field;
}

export function optionalStringAt(value: unknown, path: readonly number[]): string | null {
  const field = fieldAt(value, path);
  return typeof field === 'string' ? field : null;
}

export function numberAt(value: unknown, path: readonly number[], label: string): number {
  const field = fieldAt(value, path);
  if (typeof field !== 'number') {
    throw shapeMismatch(label, path);
  }
  return field;
}

export function arrayAt(value: unknown, path: readonly number[], label: string): unknown[] {
  const field = fieldAt(value, path);
  if (!Array.isArray(field)) {
    throw shapeMismatch(label, path);
  }
  return field;
}

export function optionalArrayAt(value: unknown, path: readonly number[]): unknown[] {
  const field = fieldAt(value, path);
  return Array.isArray(field) ? field : [];
}

function readEnvelopeRows(body: string): unknown[][] {
  const text = body.startsWith(XSSI_PREFIX) ? body.slice(XSSI_PREFIX.length) : body;
  const rows: unknown[][] = [];
  for (const line of text.split('\n')) {
    collectRows(parseChunk(line.trim()), rows);
  }
  return rows;
}

function parseChunk(line: string): unknown {
  if (!line.startsWith('[')) {
    return null;
  }
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function collectRows(chunk: unknown, rows: unknown[][]): void {
  if (!Array.isArray(chunk)) {
    return;
  }
  for (const row of chunk) {
    if (Array.isArray(row)) {
      rows.push(row);
    }
  }
}

function decodePayload(payload: unknown, rpcId: string): unknown {
  if (typeof payload !== 'string') {
    throw providerChanged(`${rpcId} returned an error response`);
  }
  try {
    return JSON.parse(payload);
  } catch {
    throw providerChanged(`${rpcId} payload is not valid JSON`);
  }
}

function shapeMismatch(label: string, path: readonly number[]): Error {
  return providerChanged(`Unexpected response shape: ${label} at [${path.join(',')}]`);
}
