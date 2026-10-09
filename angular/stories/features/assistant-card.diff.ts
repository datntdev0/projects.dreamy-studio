import { ScriptingDiff, ScriptingDiffField } from '@services/models/assistant.models';
import { ScriptingDiffRow, ScriptingDiffSegment } from '@services/models/assistant.models';
import { ScriptingDiffStats, ScriptingFieldChange } from '@services/models/assistant.models';
import { ScriptingSegmentKind } from '@services/models/assistant.models';
import { ScriptBlock } from '@services/models/scripting.models';

interface AlignStep<T> {
  kind: ScriptingSegmentKind;
  left: T | null;
  right: T | null;
}

const MILLISECONDS = 1000;
const MAX_WORD_CELLS = 40_000;
const DIFF_FIELDS: ScriptingDiffField[] = ['type', 'who', 'paren', 'ext'];
const WORD_SPLIT = /(\s+)/;

function lcsTable<T>(left: T[], right: T[], same: (a: T, b: T) => boolean): number[][] {
  const table = Array.from({ length: left.length + 1 }, () =>
    new Array<number>(right.length + 1).fill(0),
  );
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      table[i][j] = same(left[i], right[j])
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  return table;
}

function alignSequences<T>(left: T[], right: T[], same: (a: T, b: T) => boolean): AlignStep<T>[] {
  const table = lcsTable(left, right, same);
  const steps: AlignStep<T>[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && same(left[i], right[j])) {
      steps.push({ kind: 'same', left: left[i++], right: right[j++] });
    } else if (j >= right.length || (i < left.length && table[i + 1][j] >= table[i][j + 1])) {
      steps.push({ kind: 'removed', left: left[i++], right: null });
    } else {
      steps.push({ kind: 'added', left: null, right: right[j++] });
    }
  }
  return steps;
}

function sameBlockId(left: ScriptBlock, right: ScriptBlock): boolean {
  return left.id === right.id;
}

function sameToken(left: string, right: string): boolean {
  return left === right;
}

function blockText(block: ScriptBlock): string {
  switch (block.type) {
    case 'pause':
      return `${(block.ms / MILLISECONDS).toFixed(1)}s`;
    case 'scene':
      return [block.loc, block.time].filter(Boolean).join(' — ');
    case 'shot':
      return [block.shot, block.text].filter(Boolean).join(' — ');
    default:
      return block.text;
  }
}

function pushSegment(segments: ScriptingDiffSegment[], kind: ScriptingSegmentKind, text: string) {
  const last = segments.at(-1);
  if (last && last.kind === kind) {
    last.text += text;
  } else {
    segments.push({ kind, text });
  }
}

function stepToken(step: AlignStep<string>): string {
  return step.left ?? step.right ?? '';
}

export function wordDiff(from: string, to: string): ScriptingDiffSegment[] {
  const left = from.split(WORD_SPLIT).filter(Boolean);
  const right = to.split(WORD_SPLIT).filter(Boolean);
  if (left.length * right.length > MAX_WORD_CELLS) {
    return [
      { kind: 'removed', text: from },
      { kind: 'added', text: to },
    ].filter((segment) => segment.text.length > 0) as ScriptingDiffSegment[];
  }
  const segments: ScriptingDiffSegment[] = [];
  for (const step of alignSequences(left, right, sameToken)) {
    pushSegment(segments, step.kind, stepToken(step));
  }
  return segments;
}

function fieldChanges(from: ScriptBlock, to: ScriptBlock): ScriptingFieldChange[] {
  return DIFF_FIELDS.filter((field) => from[field] !== to[field]).map((field) => ({
    field,
    from: from[field],
    to: to[field],
  }));
}

function wholeRow(block: ScriptBlock, kind: 'same' | 'added' | 'removed'): ScriptingDiffRow {
  return {
    op: kind,
    block,
    segments: [{ kind, text: blockText(block) }],
    fields: [],
  };
}

function pairedRow(from: ScriptBlock, to: ScriptBlock): ScriptingDiffRow {
  const before = blockText(from);
  const after = blockText(to);
  const fields = fieldChanges(from, to);
  if (before === after && fields.length === 0) {
    return wholeRow(to, 'same');
  }
  return {
    op: 'changed',
    block: to,
    segments: before === after ? [{ kind: 'same', text: after }] : wordDiff(before, after),
    fields,
  };
}

function stepRow(step: AlignStep<ScriptBlock>): ScriptingDiffRow {
  if (step.left && step.right) {
    return pairedRow(step.left, step.right);
  }
  return step.left ? wholeRow(step.left, 'removed') : wholeRow(step.right as ScriptBlock, 'added');
}

function diffRows(current: ScriptBlock[], incoming: ScriptBlock[]): ScriptingDiffRow[] {
  return alignSequences(current, incoming, sameBlockId).map(stepRow);
}

function diffStats(rows: ScriptingDiffRow[]): ScriptingDiffStats {
  const stats: ScriptingDiffStats = { added: 0, removed: 0, changed: 0 };
  for (const row of rows) {
    if (row.op !== 'same') {
      stats[row.op]++;
    }
  }
  return stats;
}

export function scriptingDiff(current: ScriptBlock[], incoming: ScriptBlock[]): ScriptingDiff {
  const rows = diffRows(current, incoming);
  return { stats: diffStats(rows), rows };
}
