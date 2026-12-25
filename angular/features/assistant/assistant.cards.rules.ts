import { AssistantActionStatus, AssistantLookbookKind } from '@services/models/assistant.models';
import { DictionaryDiffField } from '@services/models/assistant.models';
import { ScriptingDiffField, ScriptingDiffOp } from '@services/models/assistant.models';
import { ScriptingDiffStats, StorybookDiffField } from '@services/models/assistant.models';
import { DictEntryType } from '@services/models/novel.models';
import { BlockType } from '@services/models/scripting.models';
import { LanguageKey } from '@shared/language/language.models';

import { ActionStatusView, DiffEntry, DiffRowEntry, DiffRowLike } from './assistant.cards.models';
import { DiffStatKeys, DiffStatView } from './assistant.cards.models';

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

export const SCRIPTING_STAT_KEYS: DiffStatKeys = {
  added: 'assistant.card.stats.added',
  removed: 'assistant.card.stats.removed',
  changed: 'assistant.card.stats.changed',
};

export const LOOKBOOK_STAT_KEYS: DiffStatKeys = {
  added: 'assistant.card.lookbook.stats.added',
  changed: 'assistant.card.lookbook.stats.changed',
};

export const STORYBOOK_STAT_KEYS: DiffStatKeys = {
  added: 'assistant.card.storybook.stats.added',
  removed: 'assistant.card.storybook.stats.removed',
  changed: 'assistant.card.storybook.stats.changed',
};

export const DICTIONARY_STAT_KEYS: DiffStatKeys = {
  added: 'assistant.card.dictionary.stats.added',
  removed: 'assistant.card.dictionary.stats.removed',
  changed: 'assistant.card.dictionary.stats.changed',
};

export const LOOKBOOK_KIND_ICONS: Record<AssistantLookbookKind, string> = {
  character: 'user',
  location: 'globe',
  artifact: 'cube',
};

const STAT_OPS: (keyof ScriptingDiffStats)[] = ['added', 'removed', 'changed'];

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

export function storybookFieldKey(field: StorybookDiffField): LanguageKey {
  return `assistant.card.storybook.field.${field}` as LanguageKey;
}

export function dictionaryFieldKey(field: DictionaryDiffField): LanguageKey {
  return `common.${field}`;
}

export function dictionaryTypeKey(type: DictEntryType): LanguageKey {
  return `novel.translation.dict.type.${type}`;
}

export function lookbookKindKey(kind: AssistantLookbookKind): LanguageKey {
  return `assistant.card.lookbook.kind.${kind}` as LanguageKey;
}

export function lookbookVariantKey(kind: AssistantLookbookKind): LanguageKey {
  return `lookbook.variant.${kind}` as LanguageKey;
}

export function statViews(stats: ScriptingDiffStats, keys: DiffStatKeys): DiffStatView[] {
  return STAT_OPS.filter((op) => keys[op] !== undefined && stats[op] > 0).map((op) => ({
    op,
    mark: DIFF_MARKS[op],
    count: stats[op],
    key: keys[op] as LanguageKey,
  }));
}

export function isPending(status: AssistantActionStatus): boolean {
  return status === 'pending';
}

function rowEntry<T extends DiffRowLike>(
  keyOf: (row: T) => string,
  row: T,
  index: number,
): DiffRowEntry<T> {
  return { kind: 'row', key: `${row.op}-${keyOf(row)}-${index}`, row };
}

export function rowEntries<T extends DiffRowLike>(
  rows: T[],
  keyOf: (row: T) => string,
): DiffEntry<T>[] {
  return rows.map((row, index) => rowEntry(keyOf, row, index));
}

function widenVisible(visible: boolean[], index: number): void {
  const from = Math.max(0, index - DIFF_CONTEXT);
  const to = Math.min(visible.length - 1, index + DIFF_CONTEXT);
  for (let near = from; near <= to; near++) {
    visible[near] = true;
  }
}

function visibleMask(rows: DiffRowLike[]): boolean[] {
  const visible = rows.map((row) => row.op !== 'same');
  rows.forEach((row, index) => {
    if (row.op !== 'same') {
      widenVisible(visible, index);
    }
  });
  return visible;
}

function flushHidden<T extends DiffRowLike>(
  entries: DiffEntry<T>[],
  hidden: DiffRowEntry<T>[],
): void {
  if (hidden.length >= MIN_GAP) {
    entries.push({ kind: 'gap', key: `gap-${hidden[0].key}`, count: hidden.length });
  } else {
    entries.push(...hidden);
  }
  hidden.length = 0;
}

export function collapseRows<T extends DiffRowLike>(
  rows: T[],
  keyOf: (row: T) => string,
): DiffEntry<T>[] {
  const visible = visibleMask(rows);
  const entries: DiffEntry<T>[] = [];
  const hidden: DiffRowEntry<T>[] = [];
  rows.forEach((row, index) => {
    const entry = rowEntry(keyOf, row, index);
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
