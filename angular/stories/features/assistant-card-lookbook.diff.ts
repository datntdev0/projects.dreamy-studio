import { AssistantLookbookKind, LookbookDiff } from '@services/models/assistant.models';
import { LookbookDiffRow, LookbookIncoming } from '@services/models/assistant.models';
import { ScriptingDiffStats } from '@services/models/assistant.models';

import { wordDiff } from './assistant-card.diff';

export interface LookbookMockVariant {
  id: string;
  name: string;
  base: boolean;
  description: string;
}

export interface LookbookMockEntry {
  id: string;
  kind: AssistantLookbookKind;
  name: string;
  description: string;
  variants: LookbookMockVariant[];
}

function textRow(
  target: LookbookDiffRow['target'],
  id: string,
  name: string,
  current: string,
  next: string | undefined,
): LookbookDiffRow {
  const after = next?.trim();
  if (after === undefined || after === current) {
    const segments = current ? [{ kind: 'same' as const, text: current }] : [];
    return { target, id, name, op: 'same', segments };
  }
  return { target, id, name, op: 'changed', segments: wordDiff(current, after) };
}

function variantRow(incoming: LookbookIncoming, variant: LookbookMockVariant): LookbookDiffRow {
  const next = incoming.variants.find((item) => item.id === variant.id)?.description;
  return textRow('variant', variant.id, variant.name, variant.description, next);
}

function diffStats(rows: LookbookDiffRow[]): ScriptingDiffStats {
  const changed = rows.filter((row) => row.op === 'changed').length;
  return { added: 0, removed: 0, changed };
}

export function lookbookDiff(entry: LookbookMockEntry, incoming: LookbookIncoming): LookbookDiff {
  const head = textRow(
    'entry',
    entry.id,
    entry.name,
    entry.description,
    incoming.description ?? undefined,
  );
  const variants = entry.variants
    .filter((variant) => !variant.base)
    .map((variant) => variantRow(incoming, variant));
  const rows = [head, ...variants];
  return { stats: diffStats(rows), rows };
}
