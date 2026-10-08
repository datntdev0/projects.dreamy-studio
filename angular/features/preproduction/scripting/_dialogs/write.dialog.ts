import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { RangeFields } from '@components/range-fields';
import { SegmentOption, Segments } from '@components/segments';
import { ChapterRow, displayName } from '@services/models/novel.models';
import { ProjectSummary } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { PipelineContextService } from '@services/pipeline-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked, fieldValue } from '@shared/utils/dom';
import { formatCount, rangeText } from '@shared/utils/format';

import { ScriptingDialogsService } from '../scripting.dialogs.service';
import { ScriptNarration, ScriptWriteDraft, ScriptWritePlan } from '../scripting.models';
import { ScriptWriteScope } from '../scripting.models';
import { ScriptingService } from '../scripting.service';
import { busyChapterIds, clampSeq, emptyWriteDraft, planWrite } from '../scripting.write.rules';
import { presetWriteScope, scriptedChapterIds, sumWords } from '../scripting.write.rules';
import { SCRIPT_NARRATION_KEYS, SCRIPT_NARRATIONS } from '../scripting.write.rules';
import { SCRIPT_WRITE_SCOPE_KEYS, SCRIPT_WRITE_SCOPES } from '../scripting.write.rules';
import { SCRIPT_WRITE_ATTEMPTS } from '../scripting.write.rules';
import { ScriptingWriteService } from '../scripting.write.service';

function toAttemptOption(value: number): SegmentOption {
  return { value: String(value), label: String(value) };
}

function isListedRow(ids: Set<string>, row: ChapterRow): boolean {
  return ids.has(row.id);
}

function chapterIdOf(chapter: { id: string }): string {
  return chapter.id;
}

function seqOfRow(row: ChapterRow): number {
  return row.seq;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-write-dialog',
  imports: [Button, Icon, ModeOption, RangeFields, Segments, CoreModule],
  templateUrl: './write.dialog.html',
  host: { 'data-testid': 'scripting-write-dialog' },
})
export class ScriptingWriteDialog {
  private readonly dialogs = inject(ScriptingDialogsService);
  private readonly writer = inject(ScriptingWriteService);
  private readonly scripting = inject(ScriptingService);
  private readonly pipelines = inject(PipelineContextService);
  private readonly projects = inject(ProjectContextService);
  private readonly novels = inject(NovelContextService);
  private readonly languageService = inject(LanguageService);

  readonly scopes = SCRIPT_WRITE_SCOPES;
  readonly attemptOptions = SCRIPT_WRITE_ATTEMPTS.map(toAttemptOption);
  readonly draft = signal<ScriptWriteDraft>(emptyWriteDraft());
  readonly starting = signal(false);
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly open = computed(this.buildOpen.bind(this));
  readonly project = computed(this.buildProject.bind(this));
  readonly novelName = computed(this.buildNovelName.bind(this));
  readonly chapters = computed(this.buildChapters.bind(this));
  readonly plan = computed(this.buildPlan.bind(this));
  readonly words = computed(this.buildWords.bind(this));
  readonly firstSeq = computed(this.buildFirstSeq.bind(this));
  readonly lastSeq = computed(this.buildLastSeq.bind(this));
  readonly narrationOptions = computed(this.buildNarrationOptions.bind(this));
  readonly canStart = computed(this.buildCanStart.bind(this));

  constructor() {
    effect(this.prepareOnOpen.bind(this));
  }

  scopeKey(scope: ScriptWriteScope): LanguageKey {
    return SCRIPT_WRITE_SCOPE_KEYS[scope];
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

  close(): void {
    this.dialogs.closeWrite();
  }

  onScope(scope: ScriptWriteScope): void {
    this.patch({ scope });
  }

  onFrom(event: Event): void {
    const input = event.target as HTMLInputElement;
    const fromSeq = clampSeq(Number(fieldValue(event)), this.chapters());
    input.value = String(fromSeq);
    this.patch({ scope: 'range', fromSeq, toSeq: Math.max(this.draft().toSeq, fromSeq) });
  }

  onTo(event: Event): void {
    const input = event.target as HTMLInputElement;
    const toSeq = clampSeq(Number(fieldValue(event)), this.chapters());
    input.value = String(toSeq);
    this.patch({ scope: 'range', toSeq, fromSeq: Math.min(this.draft().fromSeq, toSeq) });
  }

  onOverwrite(event: Event): void {
    this.patch({ overwrite: fieldChecked(event) });
  }

  onNarration(value: string): void {
    this.patch({ narration: value as ScriptNarration });
  }

  attemptsValue(): string {
    return String(this.draft().maxAttempts);
  }

  onAttempts(value: string): void {
    this.patch({ maxAttempts: Number(value) });
  }

  onHeading(event: Event): void {
    this.patch({ heading: fieldChecked(event) });
  }

  onPause(event: Event): void {
    this.patch({ pause: fieldChecked(event) });
  }

  async start(): Promise<void> {
    const projectId = this.projectId();
    if (projectId === null || !this.canStart()) {
      return;
    }
    this.starting.set(true);
    const started = await this.writer.start(projectId, this.draft(), this.plan().run);
    this.starting.set(false);
    if (started) {
      this.close();
    }
  }

  private patch(change: Partial<ScriptWriteDraft>): void {
    this.draft.set({ ...this.draft(), ...change });
  }

  private prepareOnOpen(): void {
    const projectId = this.projectId();
    if (projectId !== null) {
      untracked(this.prepare.bind(this, projectId));
    }
  }

  private async prepare(projectId: number): Promise<void> {
    this.draft.set(emptyWriteDraft());
    this.starting.set(false);
    await Promise.all([this.projects.ensureLoaded(), this.novels.ensureLoaded()]);
    await this.scripting.ensureLoaded(projectId);
    await this.scripting.ensureProjectChapters(projectId);
    this.draft.set(presetWriteScope(this.draft(), this.chapters(), this.plan()));
  }

  private buildProjectId(): number | null {
    return this.dialogs.write()?.projectId ?? null;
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
    const novelId = this.project()?.novelId ?? null;
    if (projectId === null || novelId === null) {
      return [];
    }
    const ids = new Set(this.scripting.projectChapters(projectId).map(chapterIdOf));
    return this.novels.chaptersOf(novelId).filter(isListedRow.bind(null, ids));
  }

  private buildPlan(): ScriptWritePlan {
    const projectId = this.projectId();
    if (projectId === null) {
      return { run: [], keep: [], busy: [], missing: [] };
    }
    const scripted = scriptedChapterIds(this.scripting.scriptOf(projectId));
    const busy = busyChapterIds(this.pipelines.running(), projectId);
    return planWrite(this.chapters(), scripted, busy, this.draft());
  }

  private buildWords(): number {
    return sumWords(this.plan().run);
  }

  private buildFirstSeq(): number {
    return this.chapters()[0]?.seq ?? 1;
  }

  private buildLastSeq(): number {
    const rows = this.chapters();
    return rows[rows.length - 1]?.seq ?? 1;
  }

  private buildNarrationOptions(): SegmentOption[] {
    return SCRIPT_NARRATIONS.map(this.toNarrationOption.bind(this));
  }

  private toNarrationOption(narration: ScriptNarration): SegmentOption {
    return {
      value: narration,
      label: this.languageService.translate(SCRIPT_NARRATION_KEYS[narration]),
    };
  }

  private buildCanStart(): boolean {
    return this.plan().run.length > 0 && !this.starting();
  }
}
