import { ExporterEpisode, ExporterEpisodeBook } from '@services/models/exporter.models';
import { ExporterMedia, ExporterUnit, MAIN_EPISODE_ID } from '@services/models/exporter.models';

import { episodeTitle, isSplit, splitUnits, unitIdOf } from './exporter.episodes.rules';
import { ExporterChapter, ExporterSequenceDraft } from './exporter.models';
import { defaultNarration, narrationOf, storybookOf } from './exporter.rules';

export function chaptersOf(units: ExporterUnit[], catalog: ExporterMedia[]): ExporterChapter[] {
  return units.map(chapterOf.bind(null, catalog, narrationOf(catalog)));
}

function chapterOf(
  catalog: ExporterMedia[],
  narrations: ExporterMedia[],
  unit: ExporterUnit,
): ExporterChapter {
  const narrationId = defaultNarration(unit, narrations);
  const narration = narrations.find(hasMediaId.bind(null, narrationId));
  const storyMs = storybookOf(unit, catalog)?.durationMs ?? 0;
  return { unit, narrationId, durationMs: Math.max(storyMs, narration?.durationMs ?? 0) };
}

function hasMediaId(id: string | null, media: ExporterMedia): boolean {
  return media.id === id;
}

export function draftsOfBook(
  book: ExporterEpisodeBook | null,
  units: ExporterUnit[],
): ExporterSequenceDraft[] {
  const order = units.map(unitIdOf);
  if (!book || !isSplit(book.plan)) {
    return [draftOf(MAIN_EPISODE_ID, MAIN_EPISODE_ID, '', order)];
  }
  return book.episodes.map(draftOfEpisode.bind(null, order));
}

function draftOfEpisode(order: string[], episode: ExporterEpisode): ExporterSequenceDraft {
  return draftOf(episode.id, episode.id, episode.title, inOrder(order, episode.unitIds));
}

export function draftOf(
  key: string,
  id: string,
  title: string,
  unitIds: string[],
): ExporterSequenceDraft {
  return { key, id, title, unitIds, rebuild: false };
}

export function batchDrafts(
  units: ExporterUnit[],
  size: number,
  template: string,
  stored: ExporterSequenceDraft[],
): ExporterSequenceDraft[] {
  return splitUnits(units, 'chapter', size).map(batchDraftOf.bind(null, template, stored));
}

function batchDraftOf(
  template: string,
  stored: ExporterSequenceDraft[],
  units: ExporterUnit[],
  index: number,
): ExporterSequenceDraft {
  const unitIds = units.map(unitIdOf);
  const kept = stored.find(coversUnits.bind(null, unitIds));
  return kept ?? draftOf(`batch-${unitIds[0]}`, '', episodeTitle(template, index + 1), unitIds);
}

export function coversUnits(unitIds: string[], draft: ExporterSequenceDraft): boolean {
  return draft.unitIds.join('|') === unitIds.join('|');
}

export function assignUnits(
  drafts: ExporterSequenceDraft[],
  order: string[],
  key: string,
  unitIds: string[],
  selected: boolean,
): ExporterSequenceDraft[] {
  return drafts.map(reassign.bind(null, order, key, new Set(unitIds), selected));
}

function reassign(
  order: string[],
  key: string,
  moved: ReadonlySet<string>,
  selected: boolean,
  draft: ExporterSequenceDraft,
): ExporterSequenceDraft {
  const kept = draft.unitIds.filter(isOutside.bind(null, moved));
  const added = selected && draft.key === key ? [...moved] : [];
  if (added.length === 0 && kept.length === draft.unitIds.length) {
    return draft;
  }
  return { ...draft, unitIds: inOrder(order, [...kept, ...added]) };
}

function isOutside(ids: ReadonlySet<string>, id: string): boolean {
  return !ids.has(id);
}

function inOrder(order: string[], unitIds: string[]): string[] {
  const wanted = new Set(unitIds);
  return order.filter(wanted.has.bind(wanted));
}

export function movedDraft(
  drafts: ExporterSequenceDraft[],
  index: number,
  direction: -1 | 1,
): ExporterSequenceDraft[] {
  const next = [...drafts];
  const [draft] = next.splice(index, 1);
  next.splice(index + direction, 0, draft);
  return next;
}

export function isWholeBook(draft: ExporterSequenceDraft, unitCount: number): boolean {
  return draft.id === MAIN_EPISODE_ID && draft.unitIds.length === unitCount;
}

export function episodesOfDrafts(drafts: ExporterSequenceDraft[]): ExporterEpisode[] {
  return drafts.map(episodeOfDraft);
}

function episodeOfDraft(draft: ExporterSequenceDraft, index: number): ExporterEpisode {
  const id = draft.id === MAIN_EPISODE_ID ? '' : draft.id;
  return { id, no: index + 1, title: draft.title.trim(), unitIds: draft.unitIds };
}

export function sameStructure(
  left: ExporterSequenceDraft[],
  right: ExporterSequenceDraft[],
): boolean {
  return left.length === right.length && left.every(isSameAt.bind(null, right));
}

function isSameAt(
  others: ExporterSequenceDraft[],
  draft: ExporterSequenceDraft,
  index: number,
): boolean {
  const other = others[index];
  return (
    other.key === draft.key && other.title === draft.title && coversUnits(draft.unitIds, other)
  );
}
