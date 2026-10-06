import { PromptKindId, PromptValues } from '@services/models/prompt.models';

import { KbSubject, LookbookBook, LookbookContext, LookbookEngineDef } from './lookbook.models';
import { LookbookEntry, LookbookGroup, LookbookKind, LookbookKindDef } from './lookbook.models';
import { LookbookImage, LookbookProgress, LookbookSection, LookbookTab } from './lookbook.models';
import { LookbookTarget, LookbookVariant, LookbookVariantRef } from './lookbook.models';
import { LookbookVersion, LookbookVersionNav, LookbookView } from './lookbook.models';

export const LOOKBOOK_MEDIA_SCHEME = 'dreamy-lookbook';

const STATIC_IMAGE_PREFIXES = ['assets/', 'http', 'data:', 'blob:'];

export const LOOKBOOK_KINDS: LookbookKindDef[] = [
  {
    id: 'character',
    icon: 'user',
    labelKey: 'lookbook.kind.character',
    variantKey: 'lookbook.variant.character',
    addKey: 'lookbook.add.character',
    newNameKey: 'lookbook.new.character',
    aspect: 'landscape',
    prompt: 'lookbook.character.outfit',
    base: {
      nameKey: 'lookbook.base.name',
      hintKey: 'lookbook.base.character',
      prompt: 'lookbook.character.base',
    },
  },
  {
    id: 'location',
    icon: 'globe',
    labelKey: 'lookbook.kind.location',
    variantKey: 'lookbook.variant.location',
    addKey: 'lookbook.add.location',
    newNameKey: 'lookbook.new.location',
    aspect: 'landscape',
    prompt: 'lookbook.location.variant',
    base: {
      nameKey: 'lookbook.base.name',
      hintKey: 'lookbook.base.location',
      prompt: 'lookbook.location.base',
    },
  },
  {
    id: 'artifact',
    icon: 'cube',
    labelKey: 'lookbook.kind.artifact',
    variantKey: 'lookbook.variant.artifact',
    addKey: 'lookbook.add.artifact',
    newNameKey: 'lookbook.new.artifact',
    aspect: 'landscape',
    prompt: 'lookbook.artifact',
    base: null,
  },
];

export const LOOKBOOK_ENGINES: LookbookEngineDef[] = [
  { id: 'codex', labelKey: 'canvas.engine.gpt.name' },
  { id: 'flow', labelKey: 'common.googleFlow' },
];

export const DEFAULT_VIEW: LookbookView = { kind: 'character', entryId: null, variantId: null };

export function emptyBook(): LookbookBook {
  return { engine: 'codex', groups: [], entries: [], seq: 0 };
}

export function isStaticImage(path: string): boolean {
  return STATIC_IMAGE_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function kindDef(kind: LookbookKind): LookbookKindDef {
  return LOOKBOOK_KINDS.find((def) => def.id === kind) ?? LOOKBOOK_KINDS[0];
}

export function activeVersion(variant: LookbookVariant): LookbookVersion | null {
  const chosen = variant.versions.find((version) => version.no === variant.active);
  return chosen ?? variant.versions.at(-1) ?? null;
}

export function hasImage(variant: LookbookVariant): boolean {
  return variant.versions.length > 0;
}

export function readyCount(entry: LookbookEntry): number {
  return entry.variants.filter(hasImage).length;
}

export function isReady(entry: LookbookEntry): boolean {
  return entry.variants.length > 0 && readyCount(entry) === entry.variants.length;
}

export function coverOf(entry: LookbookEntry): string | null {
  const ready = entry.variants.filter(hasImage);
  const variant = ready.find((item) => !item.base) ?? ready[0];
  return variant ? (activeVersion(variant)?.path ?? null) : null;
}

export function entriesOf(entries: LookbookEntry[], kind: LookbookKind): LookbookEntry[] {
  return entries.filter((entry) => entry.kind === kind);
}

export function progressOf(entries: LookbookEntry[]): LookbookProgress {
  const variants = entries.flatMap((entry) => entry.variants);
  const done = variants.filter(hasImage).length;
  const total = variants.length;
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

export function groupsOfKind(book: LookbookBook, kind: LookbookKind): LookbookGroup[] {
  return book.groups.filter((group) => group.kind === kind);
}

export function sectionsOf(book: LookbookBook, kind: LookbookKind): LookbookSection[] {
  const own = entriesOf(book.entries, kind);
  const groups = groupsOfKind(book, kind);
  const ids = new Set(groups.map((group) => group.id));
  const sections: LookbookSection[] = groups.map((group) => ({
    group,
    entries: own.filter((entry) => entry.groupId === group.id),
  }));
  const loose = own.filter((entry) => entry.groupId === null || !ids.has(entry.groupId));
  return loose.length > 0 || groups.length === 0
    ? [...sections, { group: null, entries: loose }]
    : sections;
}

export function tabsOf(book: LookbookBook): LookbookTab[] {
  return LOOKBOOK_KINDS.map((def) => {
    const own = entriesOf(book.entries, def.id);
    return { def, count: own.length, progress: progressOf(own) };
  });
}

export function resolveEntry(book: LookbookBook, view: LookbookView): LookbookEntry | null {
  const own = entriesOf(book.entries, view.kind);
  return own.find((entry) => entry.id === view.entryId) ?? own[0] ?? null;
}

export function resolveVariant(
  entry: LookbookEntry | null,
  view: LookbookView,
): LookbookVariant | null {
  if (!entry) {
    return null;
  }
  return entry.variants.find((item) => item.id === view.variantId) ?? entry.variants[0] ?? null;
}

export function candidatesOf(
  book: LookbookBook,
  subjects: KbSubject[],
  kind: LookbookKind,
): KbSubject[] {
  const taken = new Set(book.entries.map((entry) => entry.kbId));
  return subjects.filter((subject) => subject.kind === kind && !taken.has(subject.kbId));
}

export function buildContext(
  projectId: number,
  book: LookbookBook,
  subjects: KbSubject[],
  view: LookbookView,
): LookbookContext {
  const entry = resolveEntry(book, view);
  return {
    projectId,
    book,
    view,
    kind: kindDef(view.kind),
    tabs: tabsOf(book),
    groups: groupsOfKind(book, view.kind),
    sections: sectionsOf(book, view.kind),
    entry,
    variant: resolveVariant(entry, view),
    candidates: candidatesOf(book, subjects, view.kind),
    progress: progressOf(entriesOf(book.entries, view.kind)),
  };
}

export function baseOf(entry: LookbookEntry): LookbookVariant | null {
  return entry.variants.find((variant) => variant.base) ?? null;
}

export function needsBase(entry: LookbookEntry, variant: LookbookVariant): boolean {
  return !variant.base && baseOf(entry) !== null;
}

export function canGenerate(entry: LookbookEntry, variant: LookbookVariant): boolean {
  const base = baseOf(entry);
  return !needsBase(entry, variant) || (base !== null && hasImage(base));
}

export function promptKindOf(entry: LookbookEntry, variant: LookbookVariant): PromptKindId {
  const def = kindDef(entry.kind);
  return variant.base && def.base ? def.base.prompt : def.prompt;
}

export function promptValuesOf(
  entry: LookbookEntry,
  variant: LookbookVariant,
  group: LookbookGroup | null,
): PromptValues {
  return {
    'entry.name': entry.name,
    'entry.description': entry.description.trim(),
    'entry.group': group?.name ?? '',
    'variant.name': variant.name,
    'variant.description': variant.description.trim(),
  };
}

export function nextSeq(book: LookbookBook): LookbookBook {
  return { ...book, seq: book.seq + 1 };
}

export function mapEntry(
  book: LookbookBook,
  entryId: string,
  change: (entry: LookbookEntry) => LookbookEntry,
): LookbookBook {
  return {
    ...book,
    entries: book.entries.map((entry) => (entry.id === entryId ? change(entry) : entry)),
  };
}

export function mapVariant(
  entry: LookbookEntry,
  variantId: string,
  change: (variant: LookbookVariant) => LookbookVariant,
): LookbookEntry {
  return {
    ...entry,
    variants: entry.variants.map((item) => (item.id === variantId ? change(item) : item)),
  };
}

export function blankVariant(id: string, name: string, base = false): LookbookVariant {
  return { id, name, base, description: '', prompt: '', active: null, versions: [] };
}

export function entryFromSubject(
  id: string,
  subject: KbSubject,
  variant: LookbookVariant,
  description: string,
): LookbookEntry {
  const entry: LookbookEntry = {
    id,
    kind: subject.kind,
    kbId: subject.kbId,
    name: subject.name,
    groupId: null,
    description,
    chapters: [],
    variants: [],
  };
  return { ...entry, variants: [variant] };
}

export function findTarget(
  book: LookbookBook,
  entryId: string,
  variantId: string,
): LookbookTarget | null {
  const entry = book.entries.find((item) => item.id === entryId);
  const variant = entry?.variants.find((item) => item.id === variantId);
  return entry && variant ? { entry, variant } : null;
}

export function nextVersionNo(variant: LookbookVariant): number {
  return Math.max(0, ...variant.versions.map((version) => version.no)) + 1;
}

export function withVersion(variant: LookbookVariant, image: LookbookImage): LookbookVariant {
  const no = nextVersionNo(variant);
  return { ...variant, active: no, versions: [...variant.versions, { no, ...image }] };
}

export function withoutVersion(variant: LookbookVariant, no: number): LookbookVariant {
  const versions = variant.versions.filter((version) => version.no !== no);
  if (versions.length === variant.versions.length) {
    return variant;
  }
  const keepActive = variant.active !== no && versions.some((v) => v.no === variant.active);
  return {
    ...variant,
    versions,
    active: keepActive ? variant.active : (versions.at(-1)?.no ?? null),
  };
}

export function versionNav(variant: LookbookVariant): LookbookVersionNav {
  const current = activeVersion(variant);
  const index = current ? variant.versions.indexOf(current) : -1;
  return {
    index: index + 1,
    count: variant.versions.length,
    prev: variant.versions[index - 1]?.no ?? null,
    next: index >= 0 ? (variant.versions[index + 1]?.no ?? null) : null,
  };
}

export function withActive(variant: LookbookVariant, no: number): LookbookVariant {
  return variant.versions.some((version) => version.no === no)
    ? { ...variant, active: no }
    : variant;
}

export function referencePathOf(entry: LookbookEntry, variant: LookbookVariant): string | null {
  const base = variant.base ? null : baseOf(entry);
  return base ? (activeVersion(base)?.path ?? null) : null;
}

function missingRefsOf(entries: LookbookEntry[], base: boolean): LookbookVariantRef[] {
  return entries.flatMap((entry) =>
    entry.variants
      .filter((variant) => variant.base === base && !hasImage(variant))
      .map((variant) => ({ entryId: entry.id, variantId: variant.id })),
  );
}

export function missingRefs(book: LookbookBook, kind: LookbookKind): LookbookVariantRef[] {
  const entries = entriesOf(book.entries, kind);
  return [...missingRefsOf(entries, true), ...missingRefsOf(entries, false)];
}
