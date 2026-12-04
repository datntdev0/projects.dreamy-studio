import { AssistantActionStatus, ScriptingDiffField } from '@services/models/assistant.models';
import { ScriptingDiffOp, ScriptingDiffRow } from '@services/models/assistant.models';
import { BlockType } from '@services/models/scripting.models';
import { LanguageKey } from '@shared/language/language.models';

import { ActionStatusView, ScriptingDiffEntry, ScriptingRowEntry } from './assistant.cards.models';

const DIFF_CONTEXT = 1;
const MIN_GAP = 2;

export const BLOCK_ICONS: Record<BlockType, string> = {
  heading: 'list',
  narration: 'book',
  dialogue: 'users',
  pause: 'pause',
  note: 'info',
  scene: 'frames',
  action: 'film',
  shot: 'eye',
  sfx: 'music',
};

export const DIFF_MARKS: Record<ScriptingDiffOp, string> = {
  same: ' ',
  added: '+',
  removed: '−',
  changed: '~',
};

export const ACTION_STATUS_VIEWS: Record<AssistantActionStatus, ActionStatusView> = {
  pending: { icon: 'clock', key: 'assistant.card.status.pending' },
  accepted: { icon: 'check-circle', key: 'assistant.card.status.accepted' },
  rejected: { icon: 'x-circle', key: 'assistant.card.status.rejected' },
};

export function blockTypeKey(type: BlockType | string): LanguageKey {
  return `scripting.type.${type}` as LanguageKey;
}

export function fieldKey(field: ScriptingDiffField): LanguageKey {
  return `assistant.card.field.${field}` as LanguageKey;
}

export function isPending(status: AssistantActionStatus): boolean {
  return status === 'pending';
}

function rowEntry(row: ScriptingDiffRow, index: number): ScriptingRowEntry {
  return { kind: 'row', key: `${row.op}-${row.block.id}-${index}`, row };
}

export function rowEntries(rows: ScriptingDiffRow[]): ScriptingDiffEntry[] {
  return rows.map(rowEntry);
}

function visibleMask(rows: ScriptingDiffRow[]): boolean[] {
  const visible = rows.map((row) => row.op !== 'same');
  rows.forEach((row, index) => {
    if (row.op === 'same') {
      return;
    }
    const from = Math.max(0, index - DIFF_CONTEXT);
    const to = Math.min(rows.length - 1, index + DIFF_CONTEXT);
    for (let near = from; near <= to; near++) {
      visible[near] = true;
    }
  });
  return visible;
}

function flushHidden(entries: ScriptingDiffEntry[], hidden: ScriptingRowEntry[]): void {
  if (hidden.length >= MIN_GAP) {
    entries.push({ kind: 'gap', key: `gap-${hidden[0].key}`, count: hidden.length });
  } else {
    entries.push(...hidden);
  }
  hidden.length = 0;
}

export function collapseRows(rows: ScriptingDiffRow[]): ScriptingDiffEntry[] {
  const visible = visibleMask(rows);
  const entries: ScriptingDiffEntry[] = [];
  const hidden: ScriptingRowEntry[] = [];
  rows.forEach((row, index) => {
    const entry = rowEntry(row, index);
    if (visible[index]) {
      flushHidden(entries, hidden);
      entries.push(entry);
    } else {
      hidden.push(entry);
    }
  });
  flushHidden(entries, hidden);
  return entries;
}
