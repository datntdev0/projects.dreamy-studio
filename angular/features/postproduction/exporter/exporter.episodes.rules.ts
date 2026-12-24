import { ExporterEpisode } from '@services/models/exporter.models';
import { ExporterEpisodeBasis, ExporterEpisodePlan } from '@services/models/exporter.models';
import { ExporterEpisodeSummary } from '@services/models/exporter.models';
import { ExporterRender, ExporterUnit, MAIN_EPISODE_ID } from '@services/models/exporter.models';

import { ExporterChapterSpan, ExporterEpisodeStatus } from './exporter.models';

export const EPISODE_NO_TOKEN = '{no}';
export const EPISODE_TITLE_TOKEN = '{title}';
export const EPISODE_SIZE_LIMITS = { min: 1, max: 500, initial: 10 };

export function unitIdOf(unit: ExporterUnit): string {
  return unit.id;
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

export function episodeCode(no: number): string {
  return `SQ${String(no).padStart(2, '0')}`;
}

export function episodeTitle(template: string, no: number): string {
  return template.split(EPISODE_NO_TOKEN).join(String(no)).trim();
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
