import { ChapterRow, isRowInRange } from '@services/models/novel.models';
import { PipelineSnapshot, PipelineStartRequest } from '@services/models/pipeline.models';
import { TaskRequest } from '@services/models/pipeline.models';
import { LanguageKey } from '@shared/language/language.models';

import { LookbookBook, LookbookDescribeDraft, LookbookDescribePlan } from './lookbook.models';
import { LookbookDescribeScope, LookbookEntry, LookbookKind } from './lookbook.models';

export const LOOKBOOK_DESCRIBE_KIND = 'lookbookDescription';
export const LOOKBOOK_DESCRIBE_SCOPES: LookbookDescribeScope[] = ['missing', 'range', 'all'];
export const LOOKBOOK_DESCRIBE_KINDS: LookbookKind[] = ['character', 'location', 'artifact'];
export const LOOKBOOK_DESCRIBE_BATCHES: number[] = [3, 5, 10];
export const LOOKBOOK_DESCRIBE_ATTEMPTS: number[] = [0, 1, 2, 3];
export const DEFAULT_DESCRIBE_BATCH = 5;
export const DEFAULT_DESCRIBE_ATTEMPTS = 2;

export const LOOKBOOK_DESCRIBE_SCOPE_KEYS: Record<LookbookDescribeScope, LanguageKey> = {
  missing: 'lookbook.describe.scope.missing',
  range: 'lookbook.describe.scope.range',
  all: 'lookbook.describe.scope.all',
};

const BATCH_LABEL_PREFIX = 'Ch.';
const BATCH_LABEL_JOIN = '–';

export function emptyDescribeDraft(): LookbookDescribeDraft {
  return {
    scope: 'missing',
    fromSeq: 1,
    toSeq: 1,
    kinds: [...LOOKBOOK_DESCRIBE_KINDS],
    batchSize: DEFAULT_DESCRIBE_BATCH,
    maxAttempts: DEFAULT_DESCRIBE_ATTEMPTS,
  };
}

export function coveredChapterIds(book: LookbookBook): string[] {
  return [...new Set(book.entries.flatMap(entryChapters))];
}

export function busyChapterIds(pipelines: PipelineSnapshot[], projectId: number): string[] {
  const out: string[] = [];
  for (const pipeline of pipelines) {
    if (isDescribePipelineOf(projectId, pipeline)) {
      out.push(...Object.values(batchesParamOf(pipeline)).flat());
    }
  }
  return out;
}

export function planDescribe(
  rows: ChapterRow[],
  covered: string[],
  busy: string[],
  draft: LookbookDescribeDraft,
): LookbookDescribePlan {
  const plan: LookbookDescribePlan = { run: [], covered: [], busy: [], missing: [] };
  for (const row of rows) {
    const isBusy = busy.includes(row.id);
    const isCovered = covered.includes(row.id);
    if (!isBusy && !isCovered) {
      plan.missing.push(row.seq);
    }
    if (!inScope(row, draft) || (draft.scope === 'missing' && (isCovered || isBusy))) {
      continue;
    }
    if (isBusy) {
      plan.busy.push(row.seq);
      continue;
    }
    if (isCovered) {
      plan.covered.push(row.seq);
    }
    plan.run.push(row);
  }
  return plan;
}

export function presetDescribeScope(
  draft: LookbookDescribeDraft,
  rows: ChapterRow[],
  plan: LookbookDescribePlan,
): LookbookDescribeDraft {
  const missing = plan.missing;
  return {
    ...draft,
    scope: missing.length > 0 ? 'missing' : 'range',
    fromSeq: missing[0] ?? rows[0]?.seq ?? 1,
    toSeq: missing[missing.length - 1] ?? rows[rows.length - 1]?.seq ?? 1,
  };
}

export function toggleDescribeKind(kinds: LookbookKind[], kind: LookbookKind): LookbookKind[] {
  const next = kinds.includes(kind) ? kinds.filter(isOtherKind.bind(null, kind)) : [...kinds, kind];
  return LOOKBOOK_DESCRIBE_KINDS.filter(isListedKind.bind(null, next));
}

export function batchesOf(rows: ChapterRow[], size: number): ChapterRow[][] {
  const sorted = [...rows].sort(bySeq);
  const step = Math.max(1, size);
  const out: ChapterRow[][] = [];
  for (let index = 0; index < sorted.length; index += step) {
    out.push(sorted.slice(index, index + step));
  }
  return out;
}

export function describeRequestOf(
  projectId: number,
  draft: LookbookDescribeDraft,
  rows: ChapterRow[],
): PipelineStartRequest {
  const batches = batchesOf(rows, draft.batchSize);
  const params: Record<string, string[]> = {};
  for (const batch of batches) {
    params[batch[0].id] = batch.map(rowId);
  }
  return {
    kind: LOOKBOOK_DESCRIBE_KIND,
    projectId,
    tasks: batches.map(toTaskRequest),
    params: { kinds: draft.kinds, batches: params, maxAttempts: draft.maxAttempts },
  };
}

function entryChapters(entry: LookbookEntry): string[] {
  return entry.chapters;
}

function isDescribePipelineOf(projectId: number, pipeline: PipelineSnapshot): boolean {
  return pipeline.kind === LOOKBOOK_DESCRIBE_KIND && pipeline.projectId === projectId;
}

function batchesParamOf(pipeline: PipelineSnapshot): Record<string, string[]> {
  const batches = pipeline.params['batches'];
  return batches && typeof batches === 'object' ? (batches as Record<string, string[]>) : {};
}

function inScope(row: ChapterRow, draft: LookbookDescribeDraft): boolean {
  return draft.scope !== 'range' || isRowInRange(row, draft.fromSeq, draft.toSeq);
}

function isOtherKind(kind: LookbookKind, candidate: LookbookKind): boolean {
  return candidate !== kind;
}

function isListedKind(kinds: LookbookKind[], kind: LookbookKind): boolean {
  return kinds.includes(kind);
}

function bySeq(a: ChapterRow, b: ChapterRow): number {
  return a.seq - b.seq;
}

function rowId(row: ChapterRow): string {
  return row.id;
}

function batchLabel(batch: ChapterRow[]): string {
  const first = batch[0].seq;
  const last = batch[batch.length - 1].seq;
  return first === last
    ? `${BATCH_LABEL_PREFIX}${first}`
    : `${BATCH_LABEL_PREFIX}${first}${BATCH_LABEL_JOIN}${last}`;
}

function toTaskRequest(batch: ChapterRow[]): TaskRequest {
  return { chapterId: batch[0].id, label: batchLabel(batch) };
}
