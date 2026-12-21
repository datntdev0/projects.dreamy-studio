import { ExporterAssembleSegment, ExporterEpisode } from '@services/models/exporter.models';
import { ExporterEpisodeBasis, ExporterEpisodePlan } from '@services/models/exporter.models';
import { ExporterEpisodeSummary, ExporterMedia } from '@services/models/exporter.models';
import { ExporterRender, ExporterUnit, MAIN_EPISODE_ID } from '@services/models/exporter.models';

import { ExporterChapterSpan, ExporterEpisodeStatus } from './exporter.models';
import { defaultNarration, narrationOf, storybookOf } from './exporter.rules';

export const EPISODE_NO_TOKEN = '{no}';
export const EPISODE_TITLE_TOKEN = '{title}';
export const EPISODE_SIZE_LIMITS = { min: 1, max: 500, initial: 10 };
export const DEFAULT_EPISODE_PLAN: ExporterEpisodePlan = {
  mode: 'single',
  basis: 'chapter',
  size: EPISODE_SIZE_LIMITS.initial,
  title: '',
};

function unitIdOf(unit: ExporterUnit): string {
  return unit.id;
}

function sameUnits(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every(isAt.bind(null, right));
}

function isAt(list: string[], id: string, index: number): boolean {
  return list[index] === id;
}

function weightOf(basis: ExporterEpisodeBasis, unit: ExporterUnit): number {
  return basis === 'unit' ? 1 : unitChapterCount(unit);
}

function isRenderOf(episodeId: string, render: ExporterRender): boolean {
  return (render.episodeId ?? MAIN_EPISODE_ID) === episodeId;
}

function isBusy(render: ExporterRender): boolean {
  return render.status === 'queued' || render.status === 'running';
}

function isDone(render: ExporterRender): boolean {
  return render.status === 'done';
}

function matchesUnits(unitIds: string[], episode: ExporterEpisodeSummary): boolean {
  return sameUnits(episode.unitIds, unitIds);
}

function draftOf(
  template: string,
  current: ExporterEpisodeSummary[],
  units: ExporterUnit[],
  index: number,
): ExporterEpisode {
  const unitIds = units.map(unitIdOf);
  const kept = current.find(matchesUnits.bind(null, unitIds));
  return { id: kept?.id ?? '', no: index + 1, title: episodeTitle(template, index + 1), unitIds };
}

function matchesDraft(episode: ExporterEpisodeSummary, draft: ExporterEpisode): boolean {
  return sameUnits(draft.unitIds, episode.unitIds);
}

function unitEntry(unit: ExporterUnit): [string, ExporterUnit] {
  return [unit.id, unit];
}

export function unitChapterCount(unit: ExporterUnit): number {
  const from = unit.chapterFrom ?? null;
  const to = unit.chapterTo ?? null;
  return from !== null && to !== null && to >= from ? to - from + 1 : 1;
}

export function chapterSpan(units: ExporterUnit[]): ExporterChapterSpan | null {
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const unit of units) {
    from = Math.min(from, unit.chapterFrom ?? unit.no);
    to = Math.max(to, unit.chapterTo ?? unit.no);
  }
  return units.length === 0 ? null : { from, to };
}

export function chapterTotal(units: ExporterUnit[]): number {
  let total = 0;
  for (const unit of units) {
    total += unitChapterCount(unit);
  }
  return total;
}

export function splitUnits(
  units: ExporterUnit[],
  basis: ExporterEpisodeBasis,
  size: number,
): ExporterUnit[][] {
  const limit = Math.max(EPISODE_SIZE_LIMITS.min, Math.floor(size));
  const groups: ExporterUnit[][] = [];
  let current: ExporterUnit[] = [];
  let weight = 0;
  for (const unit of units) {
    const next = weightOf(basis, unit);
    if (current.length > 0 && weight + next > limit) {
      groups.push(current);
      current = [];
      weight = 0;
    }
    current.push(unit);
    weight += next;
  }
  if (current.length > 0) {
    groups.push(current);
  }
  return groups;
}

export function groupsFromBreaks(
  units: ExporterUnit[],
  breaks: ReadonlySet<string>,
): ExporterUnit[][] {
  const groups: ExporterUnit[][] = [];
  for (const unit of units) {
    if (groups.length === 0 || breaks.has(unit.id)) {
      groups.push([]);
    }
    groups[groups.length - 1].push(unit);
  }
  return groups;
}

export function breaksOf(groups: ExporterUnit[][]): Set<string> {
  const breaks = new Set<string>();
  for (const group of groups.slice(1)) {
    breaks.add(group[0].id);
  }
  return breaks;
}

export function breaksFromEpisodes(episodes: ExporterEpisode[]): Set<string> {
  const breaks = new Set<string>();
  for (const episode of episodes.slice(1)) {
    if (episode.unitIds.length > 0) {
      breaks.add(episode.unitIds[0]);
    }
  }
  return breaks;
}

export function episodeCode(no: number): string {
  return `E${String(no).padStart(2, '0')}`;
}

export function episodeTitle(template: string, no: number): string {
  return template.split(EPISODE_NO_TOKEN).join(String(no)).trim();
}

export function draftEpisodes(
  groups: ExporterUnit[][],
  template: string,
  current: ExporterEpisodeSummary[],
): ExporterEpisode[] {
  return groups.map(draftOf.bind(null, template, current));
}

export function lostEpisodes(current: ExporterEpisodeSummary[], drafts: ExporterEpisode[]): number {
  let lost = 0;
  for (const episode of current) {
    const kept = drafts.some(matchesDraft.bind(null, episode));
    if (episode.assembled && episode.id !== MAIN_EPISODE_ID && !kept) {
      lost += 1;
    }
  }
  return lost;
}

export function episodeUnits(units: ExporterUnit[], episode: ExporterEpisode): ExporterUnit[] {
  if (episode.id === MAIN_EPISODE_ID) {
    return units;
  }
  const byId = new Map(units.map(unitEntry));
  const picked: ExporterUnit[] = [];
  for (const id of episode.unitIds) {
    const unit = byId.get(id);
    if (unit) {
      picked.push(unit);
    }
  }
  return picked;
}

export function assemblySegments(
  units: ExporterUnit[],
  catalog: ExporterMedia[],
): ExporterAssembleSegment[] {
  const narrations = narrationOf(catalog);
  const segments: ExporterAssembleSegment[] = [];
  for (const unit of units) {
    const narrationMediaId = defaultNarration(unit, narrations);
    if (narrationMediaId || storybookOf(unit, catalog)) {
      segments.push({ unitId: unit.id, narrationMediaId });
    }
  }
  return segments;
}

export function episodeStatus(
  episode: ExporterEpisodeSummary,
  renders: ExporterRender[],
): ExporterEpisodeStatus {
  const own = renders.filter(isRenderOf.bind(null, episode.id));
  if (own.some(isBusy)) {
    return 'rendering';
  }
  if (own.some(isDone)) {
    return 'exported';
  }
  return episode.assembled ? 'ready' : 'empty';
}

export function episodeFileName(template: string, episode: ExporterEpisode, total: number): string {
  const digits = Math.max(2, String(total).length);
  const no = String(episode.no).padStart(digits, '0');
  const numbered = template.includes(EPISODE_NO_TOKEN) || total === 1;
  const base = numbered ? template : `${template}-${EPISODE_NO_TOKEN}`;
  return base
    .split(EPISODE_TITLE_TOKEN)
    .join(episode.title)
    .split(EPISODE_NO_TOKEN)
    .join(no)
    .trim();
}

export function isSplit(plan: ExporterEpisodePlan | null | undefined): boolean {
  return !!plan && plan.mode !== 'single';
}
