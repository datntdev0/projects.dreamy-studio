import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { ExporterAssembleSegment, ExporterEpisode } from '@services/models/exporter.models';
import { ExporterEpisodeSummary, ExporterUnit } from '@services/models/exporter.models';
import { ExporterEpisodeAssembly } from '@services/postproduction-exporter-context.service';
import { ExporterAssemblyProgress } from '@services/postproduction-exporter-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { ExporterSequenceChapters } from '../_components/sequence-chapters.component';
import { ExporterSequenceList } from '../_components/sequence-list.component';
import { ExporterDialogsService } from '../exporter.dialogs.service';
import { chapterTotal, EPISODE_SIZE_LIMITS, episodeCode } from '../exporter.episodes.rules';
import { episodeTitle, unitIdOf } from '../exporter.episodes.rules';
import { ExporterChapter, ExporterChapterRow } from '../exporter.models';
import { ExporterChapterToggle, ExporterSequenceDraft } from '../exporter.models';
import { ExporterSequenceRow } from '../exporter.models';
import { assignUnits, batchDrafts, chaptersOf, coversUnits } from '../exporter.sequences.rules';
import { draftOf, draftsOfBook, episodesOfDrafts, isWholeBook } from '../exporter.sequences.rules';
import { movedDraft, sameStructure } from '../exporter.sequences.rules';
import { ExporterService } from '../exporter.service';

const PERCENT = 100;

function chapterEntry(chapter: ExporterChapter): [string, ExporterChapter] {
  return [chapter.unit.id, chapter];
}

function claimUnits(
  owners: Map<string, ExporterSequenceRow>,
  rows: ExporterSequenceRow[],
  draft: ExporterSequenceDraft,
  index: number,
): void {
  for (const id of draft.unitIds) {
    owners.set(id, rows[index]);
  }
}

function isDraftOf(id: string, draft: ExporterSequenceDraft): boolean {
  return draft.id === id;
}

function isJobOf(id: string, job: ExporterEpisodeAssembly): boolean {
  return job.episodeId === id;
}

function unitOf(chapter: ExporterChapter): ExporterUnit {
  return chapter.unit;
}

function isOtherKey(key: string, draft: ExporterSequenceDraft): boolean {
  return draft.key !== key;
}

function episodeIdOf(job: ExporterEpisodeAssembly): string {
  return job.episodeId;
}

function hasContent(chapter: ExporterChapter): boolean {
  return chapter.durationMs > 0;
}

function hasEpisodeId(id: string, episode: ExporterEpisode): boolean {
  return episode.id === id;
}

function hasKey(key: string | null, item: { key: string }): boolean {
  return item.key === key;
}

function isBuilding(row: ExporterSequenceRow): boolean {
  return row.build;
}

function isEmptyDraft(draft: ExporterSequenceDraft): boolean {
  return draft.unitIds.length === 0;
}

function isReplacing(row: ExporterSequenceRow): boolean {
  return row.build && row.assembled;
}

function markPending(
  pending: ReadonlySet<string>,
  draft: ExporterSequenceDraft,
): ExporterSequenceDraft {
  return { ...draft, rebuild: pending.has(draft.id) };
}

function patchDraft(
  key: string,
  patch: Partial<ExporterSequenceDraft>,
  draft: ExporterSequenceDraft,
): ExporterSequenceDraft {
  return draft.key === key ? { ...draft, ...patch } : draft;
}

function segmentOf(chapter: ExporterChapter): ExporterAssembleSegment {
  return { unitId: chapter.unit.id, narrationMediaId: chapter.narrationId };
}

function sumDuration(total: number, chapter: ExporterChapter): number {
  return total + chapter.durationMs;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-sequences-dialog',
  host: { 'data-testid': 'exporter-sequences-dialog' },
  imports: [Icon, CoreModule, ExporterSequenceChapters, ExporterSequenceList],
  templateUrl: './sequences.dialog.html',
})
export class ExporterSequencesDialog {
  private readonly exporter = inject(ExporterService);
  private readonly dialogs = inject(ExporterDialogsService);
  private readonly language = inject(LanguageService);
  private readonly stored = signal<ExporterSequenceDraft[]>([]);
  private nextKey = 1;

  readonly drafts = signal<ExporterSequenceDraft[]>([]);
  readonly failed = signal(false);
  readonly picked = signal<string | null>(null);
  readonly progress = signal<ExporterAssemblyProgress | null>(null);
  readonly ready = signal(false);
  readonly saving = signal(false);
  readonly size = signal(EPISODE_SIZE_LIMITS.initial);
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly units = computed(this.buildUnits.bind(this));
  readonly chapters = computed(this.buildChapters.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
  readonly focused = computed(this.buildFocused.bind(this));
  readonly chapterRows = computed(this.buildChapterRows.bind(this));
  readonly buildCount = computed(this.buildBuildCount.bind(this));
  readonly replacedCount = computed(this.buildReplacedCount.bind(this));
  readonly removedCount = computed(this.buildRemovedCount.bind(this));
  readonly incomplete = computed(this.buildIncomplete.bind(this));
  readonly changed = computed(this.buildChanged.bind(this));
  readonly canSubmit = computed(this.buildCanSubmit.bind(this));
  readonly percent = computed(this.buildPercent.bind(this));
  readonly progressLabel = computed(this.buildProgressLabel.bind(this));
  readonly error = this.exporter.error;

  constructor() {
    effect(this.syncOpen.bind(this));
  }

  add(): void {
    const title = episodeTitle(this.titleTemplate(), this.drafts().length + 1);
    const draft = draftOf(`new-${this.nextKey++}`, '', title, []);
    this.drafts.set([...this.drafts(), draft]);
    this.picked.set(draft.key);
  }

  assemble(): void {
    const drafts = batchDrafts(this.units(), this.size(), this.titleTemplate(), this.stored());
    this.drafts.set(drafts);
    this.picked.set(drafts[0]?.key ?? null);
  }

  close(): void {
    if (!this.saving()) {
      this.dialogs.close();
    }
  }

  move(row: ExporterSequenceRow, direction: -1 | 1): void {
    this.drafts.set(movedDraft(this.drafts(), row.no - 1, direction));
  }

  remove(row: ExporterSequenceRow): void {
    const index = row.no - 1;
    const drafts = this.drafts().filter(isOtherKey.bind(null, row.key));
    this.drafts.set(drafts);
    this.picked.set(drafts[Math.min(index, drafts.length - 1)]?.key ?? null);
  }

  rename(row: ExporterSequenceRow, event: Event): void {
    this.patch(row.key, { title: fieldValue(event) });
  }

  async submit(): Promise<void> {
    const projectId = this.projectId();
    if (projectId === null || !this.canSubmit()) {
      return;
    }
    this.saving.set(true);
    this.failed.set(false);
    try {
      await this.apply(projectId);
    } finally {
      this.saving.set(false);
      this.progress.set(null);
    }
    if (!this.failed()) {
      this.close();
    }
  }

  toggleChapters(change: ExporterChapterToggle): void {
    const key = this.picked();
    if (key !== null) {
      const order = this.units().map(unitIdOf);
      this.drafts.set(assignUnits(this.drafts(), order, key, change.unitIds, change.selected));
    }
  }

  toggleRebuild(row: ExporterSequenceRow): void {
    this.patch(row.key, { rebuild: !row.rebuild });
  }

  private async apply(projectId: number): Promise<void> {
    const builds = this.rows().map(isBuilding);
    const focus = this.rows().findIndex(hasKey.bind(null, this.picked()));
    if (!(await this.saveStructure(projectId))) {
      this.failed.set(true);
      return;
    }
    const jobs = this.jobsFor(this.episodesOf(projectId), builds);
    if (jobs.length === 0) {
      return;
    }
    const focusId = this.episodesOf(projectId)[focus]?.id;
    const target = jobs.some(isJobOf.bind(null, focusId)) ? focusId : jobs[0].episodeId;
    const report = this.progress.set.bind(this.progress);
    const done = await this.exporter.assembleEpisodes(projectId, jobs, target, report);
    if (done < jobs.length) {
      this.failed.set(true);
      this.reload(projectId, new Set(jobs.slice(done).map(episodeIdOf)));
    }
  }

  private episodesOf(projectId: number): ExporterEpisodeSummary[] {
    return this.exporter.episodeBookOf(projectId)?.episodes ?? [];
  }

  private jobsFor(
    episodes: ExporterEpisodeSummary[],
    builds: boolean[],
  ): ExporterEpisodeAssembly[] {
    const jobs: ExporterEpisodeAssembly[] = [];
    this.drafts().forEach(this.pushJob.bind(this, jobs, episodes, builds));
    return jobs;
  }

  private pushJob(
    jobs: ExporterEpisodeAssembly[],
    episodes: ExporterEpisodeSummary[],
    builds: boolean[],
    draft: ExporterSequenceDraft,
    index: number,
  ): void {
    const episode = episodes[index];
    if (episode && builds[index]) {
      const segments = this.chaptersIn(draft).filter(hasContent).map(segmentOf);
      jobs.push({ episodeId: episode.id, request: { segments } });
    }
  }

  private chaptersIn(draft: ExporterSequenceDraft): ExporterChapter[] {
    const chapters = this.chapters();
    const selected: ExporterChapter[] = [];
    for (const id of draft.unitIds) {
      const chapter = chapters.get(id);
      if (chapter) {
        selected.push(chapter);
      }
    }
    return selected;
  }

  private patch(key: string, patch: Partial<ExporterSequenceDraft>): void {
    this.drafts.set(this.drafts().map(patchDraft.bind(null, key, patch)));
  }

  private reload(projectId: number, pending: ReadonlySet<string>): void {
    const stored = draftsOfBook(this.exporter.episodeBookOf(projectId), this.units());
    const index = this.rows().findIndex(hasKey.bind(null, this.picked()));
    this.stored.set(stored);
    this.drafts.set(stored.map(markPending.bind(null, pending)));
    this.picked.set(stored[Math.max(0, index)]?.key ?? null);
  }

  private async saveStructure(projectId: number): Promise<boolean> {
    const drafts = this.drafts();
    if (sameStructure(drafts, this.stored())) {
      return true;
    }
    return this.exporter.saveEpisodes(
      projectId,
      { mode: 'manual', basis: 'chapter', size: this.size(), title: this.titleTemplate() },
      episodesOfDrafts(drafts),
    );
  }

  private titleTemplate(): string {
    return this.language.translate('exporter.episodes.titleTemplate');
  }

  private buildBuildCount(): number {
    return this.rows().filter(isBuilding).length;
  }

  private buildCanSubmit(): boolean {
    const pending = this.changed() || this.buildCount() > 0;
    return this.ready() && !this.saving() && !this.incomplete() && pending;
  }

  private buildChanged(): boolean {
    return !sameStructure(this.drafts(), this.stored());
  }

  private buildChapterRows(): ExporterChapterRow[] {
    const picked = this.picked();
    const owners = this.owners();
    const rows: ExporterChapterRow[] = [];
    for (const chapter of this.chapters().values()) {
      const owner = owners.get(chapter.unit.id);
      const selected = owner !== undefined && owner.key === picked;
      rows.push({ ...chapter, selected, owner: owner && !selected ? owner.code : null });
    }
    return rows;
  }

  private owners(): Map<string, ExporterSequenceRow> {
    const rows = this.rows();
    const owners = new Map<string, ExporterSequenceRow>();
    this.drafts().forEach(claimUnits.bind(null, owners, rows));
    return owners;
  }

  private buildChapters(): Map<string, ExporterChapter> {
    const projectId = this.projectId();
    const catalog = projectId === null ? [] : this.exporter.catalogOf(projectId);
    return new Map(chaptersOf(this.units(), catalog).map(chapterEntry));
  }

  private buildFocused(): ExporterSequenceRow | null {
    return this.rows().find(hasKey.bind(null, this.picked())) ?? null;
  }

  private buildIncomplete(): boolean {
    const drafts = this.drafts();
    return drafts.length === 0 || drafts.some(isEmptyDraft);
  }

  private buildPercent(): number {
    const progress = this.progress();
    return progress ? (progress.done / progress.total) * PERCENT : 0;
  }

  private buildProgressLabel(): string {
    const progress = this.progress();
    if (!progress) {
      return this.language.translate('exporter.sequences.saving');
    }
    return this.language.translate('exporter.sequences.building', {
      no: progress.job,
      total: progress.jobs,
      percent: Math.floor(this.percent()),
    });
  }

  private buildProjectId(): number | null {
    return this.dialogs.projectIdOf('sequences');
  }

  private buildRemovedCount(): number {
    const drafts = this.drafts();
    const projectId = this.projectId();
    let removed = 0;
    for (const episode of projectId === null ? [] : this.episodesOf(projectId)) {
      removed += episode.assembled && !drafts.some(isDraftOf.bind(null, episode.id)) ? 1 : 0;
    }
    return removed;
  }

  private buildReplacedCount(): number {
    return this.rows().filter(isReplacing).length;
  }

  private buildRows(): ExporterSequenceRow[] {
    return this.drafts().map(this.rowOf.bind(this));
  }

  private rowOf(draft: ExporterSequenceDraft, index: number): ExporterSequenceRow {
    const projectId = this.projectId();
    const episodes = projectId === null ? [] : this.episodesOf(projectId);
    const units = this.units();
    const whole = isWholeBook(draft, units.length);
    const content = this.chaptersIn(draft).filter(hasContent);
    const assembled = !!draft.id && !!episodes.find(hasEpisodeId.bind(null, draft.id))?.assembled;
    const before = this.stored().find(hasKey.bind(null, draft.key));
    const stale = draft.rebuild || !assembled || !before || !coversUnits(draft.unitIds, before);
    return {
      key: draft.key,
      no: index + 1,
      code: episodeCode(index + 1),
      title: whole ? this.language.translate('exporter.episodes.whole') : draft.title,
      whole,
      chapters: chapterTotal(this.chaptersIn(draft).map(unitOf)),
      durationMs: content.reduce(sumDuration, 0),
      assembled,
      rebuild: draft.rebuild,
      build: stale && content.length > 0,
    };
  }

  private buildUnits(): ExporterUnit[] {
    const projectId = this.projectId();
    return projectId === null ? [] : this.exporter.unitsOf(projectId);
  }

  private syncOpen(): void {
    const projectId = this.projectId();
    untracked(this.openFor.bind(this, projectId));
  }

  private async openFor(projectId: number | null): Promise<void> {
    this.ready.set(false);
    this.failed.set(false);
    this.drafts.set([]);
    this.stored.set([]);
    this.picked.set(null);
    if (projectId === null) {
      return;
    }
    const plan = this.exporter.episodeBookOf(projectId)?.plan;
    this.size.set(plan?.size || EPISODE_SIZE_LIMITS.initial);
    await this.exporter.loadSequenceOptions(projectId);
    if (this.projectId() === projectId) {
      this.reload(projectId, new Set());
      this.picked.set(this.exporter.activeEpisodeOf(projectId)?.id ?? this.picked());
      this.ready.set(true);
    }
  }
}
