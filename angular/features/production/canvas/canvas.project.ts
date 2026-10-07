import { Storybook, StorybookBeat, StorybookChapter } from '@services/models/storybook.models';

import { CanvasValue } from './canvas.models';
import { ProjectImageLabels, ProjectImageOrigin, ProjectLookbookEntryWire } from './canvas.models';
import { ProjectLookbookVariantWire, ProjectLookbookWire } from './canvas.models';
import { CanvasResourceOption } from './canvas.resources';

export interface ProjectImageOption extends CanvasResourceOption {
  path: string;
  origin: ProjectImageOrigin;
}

export const PROJECT_IMAGE_PREFIX = 'project:';

export function projectImageRef(path: string): string {
  return `${PROJECT_IMAGE_PREFIX}${path}`;
}

export function projectImagePath(value: CanvasValue | undefined): string | null {
  if (typeof value !== 'string' || !value.startsWith(PROJECT_IMAGE_PREFIX)) {
    return null;
  }
  return value.slice(PROJECT_IMAGE_PREFIX.length) || null;
}

function projectImageOption(
  path: string,
  origin: ProjectImageOrigin,
  label: string,
  hint: string,
): ProjectImageOption {
  return { ref: projectImageRef(path), id: 0, label, hint, path, origin };
}

function beatOption(
  labels: ProjectImageLabels,
  chapter: StorybookChapter,
  beat: StorybookBeat,
): ProjectImageOption | null {
  if (!beat.image) {
    return null;
  }
  const label = `${chapter.no}.${beat.no} · ${labels.beat}`;
  const hint = [labels.storybook, beat.summary].filter(Boolean).join(' · ');
  return projectImageOption(beat.image, 'storybook', label, hint);
}

function chapterOptions(
  labels: ProjectImageLabels,
  chapter: StorybookChapter,
): ProjectImageOption[] {
  return chapter.beats
    .map((beat) => beatOption(labels, chapter, beat))
    .filter((option) => option !== null);
}

export function storybookImageOptions(
  book: Storybook | null,
  labels: ProjectImageLabels,
): ProjectImageOption[] {
  return book ? book.chapters.flatMap((chapter) => chapterOptions(labels, chapter)) : [];
}

function activeVersionPath(variant: ProjectLookbookVariantWire): string | null {
  const chosen = variant.versions.find((version) => version.no === variant.active);
  return (chosen ?? variant.versions.at(-1))?.path ?? null;
}

function variantOption(
  labels: ProjectImageLabels,
  entry: ProjectLookbookEntryWire,
  variant: ProjectLookbookVariantWire,
): ProjectImageOption | null {
  const path = activeVersionPath(variant);
  if (!path) {
    return null;
  }
  const label = entry.variants.length > 1 ? `${entry.name} · ${variant.name}` : entry.name;
  return projectImageOption(path, 'lookbook', label, labels.kinds[entry.kind] ?? entry.kind);
}

function entryOptions(
  labels: ProjectImageLabels,
  entry: ProjectLookbookEntryWire,
): ProjectImageOption[] {
  return entry.variants
    .map((variant) => variantOption(labels, entry, variant))
    .filter((option) => option !== null);
}

export function lookbookImageOptions(
  book: ProjectLookbookWire | null,
  labels: ProjectImageLabels,
): ProjectImageOption[] {
  return book ? book.entries.flatMap((entry) => entryOptions(labels, entry)) : [];
}
