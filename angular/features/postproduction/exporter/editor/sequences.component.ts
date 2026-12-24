import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { LazyList, LazySentinel } from '@components/lazy-list';
import { UnitRow } from '@components/unit-row';
import { ExporterEpisodeBook, ExporterEpisodeSummary } from '@services/models/exporter.models';
import { ExporterRender, ExporterUnit } from '@services/models/exporter.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { ExporterDialogsService } from '../exporter.dialogs.service';
import { chapterSpan, chapterTotal, episodeStatus } from '../exporter.episodes.rules';
import { episodeUnits, isSplit } from '../exporter.episodes.rules';
import { ExporterEpisodeRow, ExporterEpisodeStatus } from '../exporter.models';
import { shortTime } from '../exporter.rules';
import { ExporterService } from '../exporter.service';

interface SequenceMark {
  icon: string;
  tone: string;
}

interface SequenceSummary {
  done: number;
  total: number;
  percent: number;
}

const SEQUENCE_MARKS: Record<ExporterEpisodeStatus, SequenceMark | null> = {
  empty: null,
  exported: { icon: 'check-circle', tone: 'is-ok' },
  ready: { icon: 'film', tone: '' },
  rendering: { icon: 'activity', tone: 'is-busy' },
};

function isActiveRow(row: ExporterEpisodeRow): boolean {
  return row.active;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-editor-sequences',
  host: { 'data-testid': 'exporter-editor-sequences', class: 'exp-sequences' },
  imports: [Icon, LazySentinel, CoreModule, UnitRow],
  templateUrl: './sequences.component.html',
})
export class ExporterEditorSequences {
  private readonly exporter = inject(ExporterService);
  private readonly dialogs = inject(ExporterDialogsService);
  private readonly language = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly book = computed(this.buildBook.bind(this));
  readonly split = computed(this.buildSplit.bind(this));
  readonly allRows = computed(this.buildRows.bind(this));
  readonly rows = new LazyList(this.allRows, {
    key: this.projectId,
    pinned: isActiveRow,
  });
  readonly summary = computed(this.buildSummary.bind(this));
  readonly planNote = computed(this.buildPlanNote.bind(this));

  constructor() {
    effect(this.syncUnits.bind(this));
  }

  markOf(row: ExporterEpisodeRow): SequenceMark | null {
    return SEQUENCE_MARKS[row.status];
  }

  metaOf(row: ExporterEpisodeRow): string {
    const duration = row.episode.assembled
      ? shortTime(row.episode.durationMs)
      : this.language.translate('exporter.episodes.notAssembled');
    return [this.spanOf(row), duration].filter(Boolean).join(' · ');
  }

  nameOf(row: ExporterEpisodeRow): string {
    if (!this.split()) {
      return this.language.translate('exporter.episodes.whole');
    }
    const fallback = this.language.translate('exporter.episodes.defaultTitle', {
      no: row.episode.no,
    });
    return row.episode.title || fallback;
  }

  openPlan(): void {
    this.exporter.pause(this.projectId());
    this.dialogs.openAssemble(this.projectId());
  }

  select(row: ExporterEpisodeRow): void {
    void this.exporter.selectEpisode(this.projectId(), row.episode.id);
  }

  statusLabel(row: ExporterEpisodeRow): string {
    return this.language.translate(`exporter.episodes.status.${row.status}`);
  }

  private buildBook(): ExporterEpisodeBook | null {
    return this.exporter.episodeBookOf(this.projectId());
  }

  private buildPlanNote(): string {
    const plan = this.book()?.plan;
    if (!plan || !isSplit(plan)) {
      return this.language.translate('exporter.episodes.plan.single');
    }
    if (plan.mode === 'manual') {
      return this.language.translate('exporter.episodes.plan.manual');
    }
    const basis = this.language.translate(`exporter.episodes.basis.${plan.basis}`);
    return this.language.translate('exporter.episodes.plan.auto', { size: plan.size, basis });
  }

  private buildRows(): ExporterEpisodeRow[] {
    const projectId = this.projectId();
    const units = this.exporter.unitsOf(projectId);
    const renders = this.exporter.rendersOf(projectId);
    const activeId = this.exporter.activeEpisodeOf(projectId)?.id ?? null;
    const rowOf = this.rowOf.bind(this, units, renders, activeId);
    return (this.book()?.episodes ?? []).map(rowOf);
  }

  private buildSplit(): boolean {
    return isSplit(this.book()?.plan);
  }

  private buildSummary(): SequenceSummary {
    const rows = this.allRows();
    let done = 0;
    for (const row of rows) {
      done += row.status === 'exported' ? 1 : 0;
    }
    const total = rows.length;
    return { done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0 };
  }

  private rowOf(
    units: ExporterUnit[],
    renders: ExporterRender[],
    activeId: string | null,
    episode: ExporterEpisodeSummary,
  ): ExporterEpisodeRow {
    return {
      episode,
      active: episode.id === activeId,
      status: episodeStatus(episode, renders),
      units: episodeUnits(units, episode),
    };
  }

  private spanOf(row: ExporterEpisodeRow): string {
    const span = chapterSpan(row.units);
    if (!span) {
      return '';
    }
    const count = chapterTotal(row.units);
    const key = span.from === span.to ? 'exporter.episodes.spanOne' : 'exporter.episodes.span';
    return this.language.translate(key, { from: span.from, to: span.to, count });
  }

  private syncUnits(): void {
    const projectId = this.projectId();
    untracked(this.loadUnits.bind(this, projectId));
  }

  private loadUnits(projectId: number): void {
    if (this.exporter.unitsOf(projectId).length === 0) {
      void this.exporter.loadUnits(projectId);
    }
  }
}
