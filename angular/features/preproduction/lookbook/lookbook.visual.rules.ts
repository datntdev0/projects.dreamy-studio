import { PipelineSnapshot, PipelineStartRequest } from '@services/models/pipeline.models';
import { SubtaskRequest, TaskRequest } from '@services/models/pipeline.models';

import { LookbookBook, LookbookEntry, LookbookKindDef, LookbookVariant } from './lookbook.models';
import { LookbookVisualDraft, LookbookVisualGroup, LookbookVisualRow } from './lookbook.models';
import { baseOf, DEFAULT_RUN_ATTEMPTS, hasImage, LOOKBOOK_KINDS } from './lookbook.rules';

export const LOOKBOOK_VISUAL_KIND = 'lookbookVisual';

export const BASE_VARIANT_ID = 'base';

export function emptyVisualDraft(): LookbookVisualDraft {
  return { entryIds: [], maxAttempts: DEFAULT_RUN_ATTEMPTS };
}

export function busyEntryIds(pipelines: PipelineSnapshot[], projectId: number): string[] {
  const out: string[] = [];
  for (const pipeline of pipelines) {
    if (isVisualPipelineOf(projectId, pipeline)) {
      out.push(...pipeline.tasks.map(taskEntryId));
    }
  }
  return out;
}

export function visualGroupsOf(book: LookbookBook, busy: string[]): LookbookVisualGroup[] {
  return LOOKBOOK_KINDS.map(groupOf.bind(null, book, busy)).filter(hasRows);
}

export function pendingEntryIds(book: LookbookBook, busy: string[]): string[] {
  return book.entries.filter(isPendingEntry.bind(null, busy)).map(entryId);
}

export function toggleEntry(ids: string[], entryId: string): string[] {
  return ids.includes(entryId) ? ids.filter(isOtherId.bind(null, entryId)) : [...ids, entryId];
}

export function withGroup(ids: string[], group: LookbookVisualGroup, on: boolean): string[] {
  const own = group.rows.filter(isFreeRow).map(rowEntryId);
  const rest = ids.filter(isOutside.bind(null, own));
  return on ? [...rest, ...own] : rest;
}

export function isGroupOn(ids: string[], group: LookbookVisualGroup): boolean {
  const free = group.rows.filter(isFreeRow);
  return free.length > 0 && free.every(isRowIn.bind(null, ids));
}

export function selectedEntries(book: LookbookBook, draft: LookbookVisualDraft): LookbookEntry[] {
  return book.entries.filter(isEntryIn.bind(null, draft.entryIds));
}

export function imageCount(entries: LookbookEntry[]): number {
  return entries.reduce(addImages, 0);
}

export function visualRequestOf(
  projectId: number,
  draft: LookbookVisualDraft,
  book: LookbookBook,
  baseName: string,
): PipelineStartRequest {
  return {
    kind: LOOKBOOK_VISUAL_KIND,
    projectId,
    tasks: selectedEntries(book, draft).map(toTaskRequest.bind(null, baseName)),
    params: { maxAttempts: draft.maxAttempts },
  };
}

function isVisualPipelineOf(projectId: number, pipeline: PipelineSnapshot): boolean {
  return pipeline.kind === LOOKBOOK_VISUAL_KIND && pipeline.projectId === projectId;
}

function taskEntryId(task: { chapterId: string }): string {
  return task.chapterId;
}

function groupOf(book: LookbookBook, busy: string[], kind: LookbookKindDef): LookbookVisualGroup {
  const rows = book.entries.filter(isKindOf.bind(null, kind)).map(rowOf.bind(null, busy));
  return { kind, rows };
}

function hasRows(group: LookbookVisualGroup): boolean {
  return group.rows.length > 0;
}

function isKindOf(kind: LookbookKindDef, entry: LookbookEntry): boolean {
  return entry.kind === kind.id;
}

function rowOf(busy: string[], entry: LookbookEntry): LookbookVisualRow {
  return {
    entry,
    variants: variantCount(entry),
    drawn: entry.variants.filter(hasImage).length,
    busy: busy.includes(entry.id),
  };
}

function variantCount(entry: LookbookEntry): number {
  return entry.variants.length + (baseOf(entry) ? 0 : 1);
}

function isPendingEntry(busy: string[], entry: LookbookEntry): boolean {
  return !busy.includes(entry.id) && entry.variants.filter(hasImage).length < variantCount(entry);
}

function entryId(entry: LookbookEntry): string {
  return entry.id;
}

function isOtherId(entryId: string, candidate: string): boolean {
  return candidate !== entryId;
}

function isFreeRow(row: LookbookVisualRow): boolean {
  return !row.busy;
}

function rowEntryId(row: LookbookVisualRow): string {
  return row.entry.id;
}

function isOutside(ids: string[], candidate: string): boolean {
  return !ids.includes(candidate);
}

function isRowIn(ids: string[], row: LookbookVisualRow): boolean {
  return ids.includes(row.entry.id);
}

function isEntryIn(ids: string[], entry: LookbookEntry): boolean {
  return ids.includes(entry.id);
}

function addImages(total: number, entry: LookbookEntry): number {
  return total + variantCount(entry);
}

function variantSubtask(variant: LookbookVariant): SubtaskRequest {
  return { id: variant.id, label: variant.name };
}

function isExtraVariant(variant: LookbookVariant): boolean {
  return !variant.base;
}

function baseSubtask(entry: LookbookEntry, baseName: string): SubtaskRequest {
  const base = baseOf(entry);
  return base ? variantSubtask(base) : { id: BASE_VARIANT_ID, label: baseName };
}

function variantSubtasks(entry: LookbookEntry, baseName: string): SubtaskRequest[] {
  const extras = entry.variants.filter(isExtraVariant).map(variantSubtask);
  return [baseSubtask(entry, baseName), ...extras];
}

function toTaskRequest(baseName: string, entry: LookbookEntry): TaskRequest {
  return { chapterId: entry.id, label: entry.name, subtasks: variantSubtasks(entry, baseName) };
}
