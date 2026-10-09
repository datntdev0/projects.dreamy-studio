import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { RangeFields } from '@components/range-fields';
import { SegmentOption, Segments } from '@components/segments';
import { ProjectSummary } from '@services/models/project.models';
import { StorybookChapter } from '@services/models/storybook.models';
import { PipelineContextService } from '@services/pipeline-context.service';
import { StorybookContextService } from '@services/production-storybook-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldChecked, fieldValue } from '@shared/utils/dom';
import { rangeText } from '@shared/utils/format';

import { busyBeatChapterIds, clampChapterNo, emptyBeatsDraft } from '../storybook.beats.rules';
import { hasAudio, planBeats, presetBeatsScope } from '../storybook.beats.rules';
import { STORYBOOK_BEAT_SECONDS, STORYBOOK_BEATS_ATTEMPTS } from '../storybook.beats.rules';
import { STORYBOOK_BEATS_SCOPE_KEYS, STORYBOOK_BEATS_SCOPES } from '../storybook.beats.rules';
import { StorybookBeatsService } from '../storybook.beats.service';
import { StorybookDialogsService } from '../storybook.dialogs.service';
import { StorybookBeatsDraft, StorybookBeatsPlan, StorybookBeatsScope } from '../storybook.models';

function toNumberOption(value: number): SegmentOption {
  return { value: String(value), label: String(value) };
}

function toSecondsOption(value: number): SegmentOption {
  return { value: String(value), label: `${value}s` };
}

function noOfChapter(chapter: StorybookChapter): number {
  return chapter.no;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storybook-beats-dialog',
  imports: [Button, Icon, ModeOption, RangeFields, Segments, CoreModule],
  templateUrl: './beats.dialog.html',
  host: { 'data-testid': 'storybook-beats-dialog' },
})
export class StorybookBeatsDialog {
  private readonly dialogs = inject(StorybookDialogsService);
  private readonly writer = inject(StorybookBeatsService);
  private readonly storybooks = inject(StorybookContextService);
  private readonly pipelines = inject(PipelineContextService);
  private readonly projects = inject(ProjectContextService);

  readonly scopes = STORYBOOK_BEATS_SCOPES;
  readonly secondsOptions = STORYBOOK_BEAT_SECONDS.map(toSecondsOption);
  readonly attemptOptions = STORYBOOK_BEATS_ATTEMPTS.map(toNumberOption);
  readonly draft = signal<StorybookBeatsDraft>(emptyBeatsDraft());
  readonly starting = signal(false);
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly open = computed(this.buildOpen.bind(this));
  readonly project = computed(this.buildProject.bind(this));
  readonly chapters = computed(this.buildChapters.bind(this));
  readonly voiced = computed(this.buildVoiced.bind(this));
  readonly plan = computed(this.buildPlan.bind(this));
  readonly firstNo = computed(this.buildFirstNo.bind(this));
  readonly lastNo = computed(this.buildLastNo.bind(this));
  readonly canStart = computed(this.buildCanStart.bind(this));

  constructor() {
    effect(this.prepareOnOpen.bind(this));
  }

  scopeKey(scope: StorybookBeatsScope): LanguageKey {
    return STORYBOOK_BEATS_SCOPE_KEYS[scope];
  }

  rangeOf(numbers: number[]): string {
    return rangeText(numbers);
  }

  runNos(): number[] {
    return this.plan().run.map(noOfChapter);
  }

  close(): void {
    this.dialogs.closeBeats();
  }

  onScope(scope: StorybookBeatsScope): void {
    this.patch({ scope });
  }

  onFrom(event: Event): void {
    const input = event.target as HTMLInputElement;
    const fromNo = clampChapterNo(Number(fieldValue(event)), this.chapters());
    input.value = String(fromNo);
    this.patch({ scope: 'range', fromNo, toNo: Math.max(this.draft().toNo, fromNo) });
  }

  onTo(event: Event): void {
    const input = event.target as HTMLInputElement;
    const toNo = clampChapterNo(Number(fieldValue(event)), this.chapters());
    input.value = String(toNo);
    this.patch({ scope: 'range', toNo, fromNo: Math.min(this.draft().fromNo, toNo) });
  }

  onOverwrite(event: Event): void {
    this.patch({ overwrite: fieldChecked(event) });
  }

  secondsValue(): string {
    return String(this.draft().beatSeconds);
  }

  onSeconds(value: string): void {
    this.patch({ beatSeconds: Number(value) });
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
    const started = await this.writer.start(projectId, this.draft(), this.plan().run);
    this.starting.set(false);
    if (started) {
      this.close();
    }
  }

  private patch(change: Partial<StorybookBeatsDraft>): void {
    this.draft.set({ ...this.draft(), ...change });
  }

  private prepareOnOpen(): void {
    const projectId = this.projectId();
    if (projectId !== null) {
      untracked(this.prepare.bind(this, projectId));
    }
  }

  private async prepare(projectId: number): Promise<void> {
    this.draft.set(emptyBeatsDraft());
    this.starting.set(false);
    await Promise.all([this.projects.ensureLoaded(), this.storybooks.load(projectId)]);
    this.draft.set(presetBeatsScope(this.draft(), this.chapters(), this.plan()));
  }

  private buildProjectId(): number | null {
    return this.dialogs.beats()?.projectId ?? null;
  }

  private buildOpen(): boolean {
    return this.projectId() !== null;
  }

  private buildProject(): ProjectSummary | null {
    const id = this.projectId();
    return id === null ? null : (this.projects.projectById(id) ?? null);
  }

  private buildChapters(): StorybookChapter[] {
    const projectId = this.projectId();
    return projectId === null ? [] : (this.storybooks.bookOf(projectId)?.chapters ?? []);
  }

  private buildVoiced(): number {
    return this.chapters().filter(hasAudio).length;
  }

  private buildPlan(): StorybookBeatsPlan {
    const projectId = this.projectId();
    if (projectId === null) {
      return { run: [], keep: [], busy: [], silent: [], missing: [] };
    }
    const busy = busyBeatChapterIds(this.pipelines.running(), projectId);
    return planBeats(this.chapters(), busy, this.draft());
  }

  private buildFirstNo(): number {
    return this.chapters()[0]?.no ?? 1;
  }

  private buildLastNo(): number {
    const chapters = this.chapters();
    return chapters[chapters.length - 1]?.no ?? 1;
  }

  private buildCanStart(): boolean {
    return this.plan().run.length > 0 && !this.starting();
  }
}
