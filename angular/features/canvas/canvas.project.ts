import { CanvasValue, ProjectChapterWire, ProjectFrameWire } from './canvas.models';
import { ProjectImageLabels, ProjectImageOrigin, ProjectLookbookEntryWire } from './canvas.models';
import { ProjectLookbookVariantWire, ProjectLookbookWire, ProjectSceneWire } from './canvas.models';
import { ProjectStoryboardWire } from './canvas.models';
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

function frameOption(
  labels: ProjectImageLabels,
  sceneNo: string,
  scene: ProjectSceneWire,
  frame: ProjectFrameWire,
): ProjectImageOption {
  const label = `${sceneNo} · ${labels.frame} ${frame.index + 1}`;
  const hint = [labels.storyboard, scene.title].filter(Boolean).join(' · ');
  return projectImageOption(frame.path, 'storyboard', label, hint);
}

function sceneOptions(
  labels: ProjectImageLabels,
  chapter: ProjectChapterWire,
  scene: ProjectSceneWire,
  sceneIndex: number,
): ProjectImageOption[] {
  const sceneNo = `${chapter.no}.${sceneIndex + 1}`;
  return scene.frames.map((frame) => frameOption(labels, sceneNo, scene, frame));
}

function chapterOptions(
  labels: ProjectImageLabels,
  chapter: ProjectChapterWire,
): ProjectImageOption[] {
  return chapter.scenes.flatMap((scene, index) => sceneOptions(labels, chapter, scene, index));
}

export function storyboardImageOptions(
  board: ProjectStoryboardWire | null,
  labels: ProjectImageLabels,
): ProjectImageOption[] {
  return board ? board.chapters.flatMap((chapter) => chapterOptions(labels, chapter)) : [];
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
