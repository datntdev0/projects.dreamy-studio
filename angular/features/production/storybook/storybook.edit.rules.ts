import {
  StorybookBeat,
  StorybookBeatDraft,
  StorybookBlock,
} from '@services/models/storybook.models';
import { StorybookChapter, StorybookEntry } from '@services/models/storybook.models';

import { StorybookLookRow } from './storybook.models';

const LABEL_CHARS = 56;

export type StorybookBeatPatch = Partial<
  Pick<StorybookBeatDraft, 'shot' | 'prompt' | 'characters' | 'location' | 'variants'>
>;

export interface StorybookStartOption {
  id: string;
  label: string;
}

export function draftOf(beat: StorybookBeat): StorybookBeatDraft {
  return {
    from: beat.from,
    to: beat.to,
    shot: beat.shot,
    characters: beat.cast,
    location: beat.place,
    variants: beat.variants,
    prompt: beat.prompt,
  };
}

export function draftsOf(chapter: StorybookChapter): StorybookBeatDraft[] {
  return chapter.beats.map(draftOf);
}

export function blockIndex(chapter: StorybookChapter, blockId: string): number {
  return chapter.blocks.findIndex((block) => block.id === blockId);
}

function blockLabel(block: StorybookBlock, index: number): string {
  const text =
    block.text.length > LABEL_CHARS ? `${block.text.slice(0, LABEL_CHARS)}…` : block.text;
  return `${index + 1}. ${text}`;
}

function emptyDraft(from: string, to: string, source: StorybookBeatDraft): StorybookBeatDraft {
  return {
    from,
    to,
    shot: '',
    characters: source.characters,
    location: source.location,
    variants: source.variants,
    prompt: '',
  };
}

function blankDraft(): StorybookBeatDraft {
  return { from: '', to: '', shot: '', characters: [], location: null, variants: {}, prompt: '' };
}

export function createDrafts(chapter: StorybookChapter): StorybookBeatDraft[] {
  const first = chapter.blocks[0];
  const last = chapter.blocks.at(-1);
  if (!first || !last) {
    return [];
  }
  return [emptyDraft(first.id, last.id, blankDraft())];
}

export function patchDrafts(
  chapter: StorybookChapter,
  beatNo: number,
  patch: StorybookBeatPatch,
): StorybookBeatDraft[] {
  return chapter.beats.map((beat) =>
    beat.no === beatNo ? { ...draftOf(beat), ...patch } : draftOf(beat),
  );
}

export function startOptions(chapter: StorybookChapter, beatNo: number): StorybookStartOption[] {
  const index = chapter.beats.findIndex((beat) => beat.no === beatNo);
  const previous = chapter.beats[index - 1];
  const current = chapter.beats[index];
  if (!previous || !current) {
    return [];
  }
  const low = blockIndex(chapter, previous.from) + 1;
  const high = blockIndex(chapter, current.to);
  return chapter.blocks
    .map((block, position) => ({ id: block.id, label: blockLabel(block, position), position }))
    .filter((option) => option.position >= low && option.position <= high)
    .map(({ id, label }) => ({ id, label }));
}

export function moveStartDrafts(
  chapter: StorybookChapter,
  beatNo: number,
  blockId: string,
): StorybookBeatDraft[] | null {
  const index = chapter.beats.findIndex((beat) => beat.no === beatNo);
  const position = blockIndex(chapter, blockId);
  const before = chapter.blocks[position - 1];
  if (index < 1 || position < 1 || !before) {
    return null;
  }
  const drafts = draftsOf(chapter);
  drafts[index] = { ...drafts[index], from: blockId };
  drafts[index - 1] = { ...drafts[index - 1], to: before.id };
  return drafts;
}

export function splitDrafts(
  chapter: StorybookChapter,
  beatNo: number,
): StorybookBeatDraft[] | null {
  const index = chapter.beats.findIndex((beat) => beat.no === beatNo);
  const beat = chapter.beats[index];
  if (!beat) {
    return null;
  }
  const first = blockIndex(chapter, beat.from);
  const last = blockIndex(chapter, beat.to);
  if (first < 0 || last <= first) {
    return null;
  }
  const at = first + Math.ceil((last - first + 1) / 2);
  const drafts = draftsOf(chapter);
  const source = drafts[index];
  drafts[index] = { ...source, to: chapter.blocks[at - 1].id };
  drafts.splice(index + 1, 0, emptyDraft(chapter.blocks[at].id, chapter.blocks[last].id, source));
  return drafts;
}

export function removeDrafts(
  chapter: StorybookChapter,
  beatNo: number,
): StorybookBeatDraft[] | null {
  const index = chapter.beats.findIndex((beat) => beat.no === beatNo);
  if (index < 0 || chapter.beats.length < 2) {
    return null;
  }
  const drafts = draftsOf(chapter);
  const [removed] = drafts.splice(index, 1);
  if (index > 0) {
    drafts[index - 1] = { ...drafts[index - 1], to: removed.to };
  } else {
    drafts[0] = { ...drafts[0], from: removed.from };
  }
  return drafts;
}

export function variantOf(entry: StorybookEntry, variants: Record<string, string>): string {
  const chosen = variants[entry.id];
  if (chosen && entry.variants.some((variant) => variant.id === chosen)) {
    return chosen;
  }
  return (entry.variants.find((variant) => variant.base) ?? entry.variants[0])?.id ?? '';
}

export function lookRow(entry: StorybookEntry, variants: Record<string, string>): StorybookLookRow {
  return {
    entry,
    variantId: variantOf(entry, variants),
    options: entry.variants.map((variant) => ({ value: variant.id, label: variant.name })),
  };
}

export function withVariant(
  variants: Record<string, string>,
  entryId: string,
  variantId: string,
): Record<string, string> {
  return { ...variants, [entryId]: variantId };
}

export function withoutVariant(
  variants: Record<string, string>,
  entryId: string | null,
): Record<string, string> {
  return Object.fromEntries(Object.entries(variants).filter(([id]) => id !== entryId));
}
