import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { RangeFields } from '@components/range-fields';
import { SegmentOption, Segments } from '@components/segments';
import { ChapterRow, clampRowSeq, displayName, sumRowWords } from '@services/models/novel.models';
import { ProjectSummary } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { PipelineContextService } from '@services/pipeline-context.service';
import { ProjectChaptersContextService } from '@services/project-chapters-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldValue } from '@shared/utils/dom';
import { formatCount, rangeText } from '@shared/utils/format';

import { batchesOf, busyChapterIds, coveredChapterIds } from '../lookbook.describe.rules';
import { emptyDescribeDraft, planDescribe, presetDescribeScope } from '../lookbook.describe.rules';
import { toggleDescribeKind } from '../lookbook.describe.rules';
import { LOOKBOOK_DESCRIBE_KINDS, LOOKBOOK_DESCRIBE_SCOPES } from '../lookbook.describe.rules';
import { LOOKBOOK_DESCRIBE_ATTEMPTS, LOOKBOOK_DESCRIBE_BATCHES } from '../lookbook.describe.rules';
import { LOOKBOOK_DESCRIBE_SCOPE_KEYS } from '../lookbook.describe.rules';
import { LookbookDescribeService } from '../lookbook.describe.service';
import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookDescribeDraft, LookbookDescribePlan } from '../lookbook.models';
import { LookbookDescribeScope, LookbookKind, LookbookKindDef } from '../lookbook.models';
import { kindDef } from '../lookbook.rules';
import { LookbookService } from '../lookbook.service';

function toNumberOption(value: number): SegmentOption {
  return { value: String(value), label: String(value) };
}

function seqOfRow(row: ChapterRow): number {
  return row.seq;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lookbook-describe-dialog',
  imports: [Button, Icon, ModeOption, RangeFields, Segments, CoreModule],
  templateUrl: './describe.dialog.html',
  host: { 'data-testid': 'lookbook-describe-dialog' },
})
export class LookbookDescribeDialog {
  private readonly dialogs = inject(LookbookDialogsService);
  private readonly describer = inject(LookbookDescribeService);
  private readonly lookbook = inject(LookbookService);
  private readonly pipelines = inject(PipelineContextService);
  private readonly projects = inject(ProjectContextService);
  private readonly projectChapters = inject(ProjectChaptersContextService);
  private readonly novels = inject(NovelContextService);

  readonly scopes = LOOKBOOK_DESCRIBE_SCOPES;
  readonly kinds: LookbookKindDef[] = LOOKBOOK_DESCRIBE_KINDS.map(kindDef);
  readonly batchOptions = LOOKBOOK_DESCRIBE_BATCHES.map(toNumberOption);
  readonly attemptOptions = LOOKBOOK_DESCRIBE_ATTEMPTS.map(toNumberOption);
  readonly draft = signal<LookbookDescribeDraft>(emptyDescribeDraft());
  readonly starting = signal(false);
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly open = computed(this.buildOpen.bind(this));
  readonly project = computed(this.buildProject.bind(this));
  readonly novelName = computed(this.buildNovelName.bind(this));
  readonly chapters = computed(this.buildChapters.bind(this));
  readonly plan = computed(this.buildPlan.bind(this));
  readonly batchCount = computed(this.buildBatchCount.bind(this));
  readonly words = computed(this.buildWords.bind(this));
  readonly firstSeq = computed(this.buildFirstSeq.bind(this));
  readonly lastSeq = computed(this.buildLastSeq.bind(this));
  readonly canStart = computed(this.buildCanStart.bind(this));

  constructor() {
    effect(this.prepareOnOpen.bind(this));
  }

  scopeKey(scope: LookbookDescribeScope): LanguageKey {
    return LOOKBOOK_DESCRIBE_SCOPE_KEYS[scope];
  }

  rangeOf(seqs: number[]): string {
    return rangeText(seqs);
  }

  runSeqs(): number[] {
    return this.plan().run.map(seqOfRow);
  }

  count(value: number): string {
    return formatCount(value);
  }

  isKindOn(kind: LookbookKind): boolean {
    return this.draft().kinds.includes(kind);
  }

  close(): void {
    this.dialogs.closeDescribe();
  }

  onScope(scope: LookbookDescribeScope): void {
    this.patch({ scope });
  }

  onFrom(event: Event): void {
    const input = event.target as HTMLInputElement;
    const fromSeq = clampRowSeq(Number(fieldValue(event)), this.chapters());
    input.value = String(fromSeq);
    this.patch({ scope: 'range', fromSeq, toSeq: Math.max(this.draft().toSeq, fromSeq) });
  }

  onTo(event: Event): void {
    const input = event.target as HTMLInputElement;
    const toSeq = clampRowSeq(Number(fieldValue(event)), this.chapters());
    input.value = String(toSeq);
    this.patch({ scope: 'range', toSeq, fromSeq: Math.min(this.draft().fromSeq, toSeq) });
  }

  onKind(kind: LookbookKind): void {
    this.patch({ kinds: toggleDescribeKind(this.draft().kinds, kind) });
  }

  batchValue(): string {
    return String(this.draft().batchSize);
  }

  onBatch(value: string): void {
    this.patch({ batchSize: Number(value) });
  }

  attemptsValue(): string {
    return String(this.draft().maxAttempts);
  }

  onAttempts(value: string): void {
    this.patch({ maxAttempts: Number(value) });
  }

  async start(): Promise<void> {
    const projectId = this.projectId();
    if (projectId === null || !this.canStart()) {
      return;
    }
    this.starting.set(true);
    const started = await this.describer.start(projectId, this.draft(), this.plan().run);
    this.starting.set(false);
    if (started) {
      this.close();
    }
  }

  private patch(change: Partial<LookbookDescribeDraft>): void {
    this.draft.set({ ...this.draft(), ...change });
  }

  private prepareOnOpen(): void {
    const projectId = this.projectId();
    if (projectId !== null) {
      untracked(this.prepare.bind(this, projectId));
    }
  }

  private async prepare(projectId: number): Promise<void> {
    this.draft.set(emptyDescribeDraft());
    this.starting.set(false);
    await this.lookbook.ensureLoaded(projectId);
    await this.projectChapters.ensureLoaded(projectId);
    this.draft.set(presetDescribeScope(this.draft(), this.chapters(), this.plan()));
  }

  private buildProjectId(): number | null {
    return this.dialogs.describe()?.projectId ?? null;
  }

  private buildOpen(): boolean {
    return this.projectId() !== null;
  }

  private buildProject(): ProjectSummary | null {
    const id = this.projectId();
    return id === null ? null : (this.projects.projectById(id) ?? null);
  }

  private buildNovelName(): string {
    const novelId = this.project()?.novelId ?? null;
    const novel = novelId === null ? undefined : this.novels.novelById(novelId);
    return novel ? displayName(novel) : '';
  }

  private buildChapters(): ChapterRow[] {
    const projectId = this.projectId();
    return projectId === null ? [] : this.projectChapters.rowsOf(projectId);
  }

  private buildPlan(): LookbookDescribePlan {
    const projectId = this.projectId();
    if (projectId === null) {
      return { run: [], covered: [], busy: [], missing: [] };
    }
    const covered = coveredChapterIds(this.lookbook.bookOf(projectId));
    const busy = busyChapterIds(this.pipelines.running(), projectId);
    return planDescribe(this.chapters(), covered, busy, this.draft());
  }

  private buildBatchCount(): number {
    return batchesOf(this.plan().run, this.draft().batchSize).length;
  }

  private buildWords(): number {
    return sumRowWords(this.plan().run);
  }

  private buildFirstSeq(): number {
    return this.chapters()[0]?.seq ?? 1;
  }

  private buildLastSeq(): number {
    const rows = this.chapters();
    return rows[rows.length - 1]?.seq ?? 1;
  }

  private buildCanStart(): boolean {
    return this.plan().run.length > 0 && this.draft().kinds.length > 0 && !this.starting();
  }
}
