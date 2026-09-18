import { arrayAt, optionalStringAt } from '../rpc/wrb.js';

export interface Account {
  email: string | null;
  name: string | null;
}

const PERSON_PATH = [0, 0, 2];
const NAME_PATH = [...PERSON_PATH, 2, 0, 1];
const EMAIL_PATH = [...PERSON_PATH, 9, 0, 1];

export function parseAccount(payload: unknown): Account {
  arrayAt(payload, PERSON_PATH, 'o30O0e person');
  return {
    email: optionalStringAt(payload, EMAIL_PATH),
    name: optionalStringAt(payload, NAME_PATH),
  };
}

export function parseModelEntitlements(payload: unknown): string[] {
  const models: string[] = [];
  for (const entry of arrayAt(payload, [0], 'yBhWQ entitlements')) {
    const key = optionalStringAt(entry, [0]);
    if (key) {
      models.push(key);
    }
  }
  return models;
}
