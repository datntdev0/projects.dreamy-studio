import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { SegmentOption, Segments } from '@components/segments';
import { displayName } from '@services/models/novel.models';
import { ProjectSummary } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { PipelineContextService } from '@services/pipeline-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { fieldChecked } from '@shared/utils/dom';
import { formatCount } from '@shared/utils/format';

import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookEntry, LookbookVisualDraft, LookbookVisualGroup } from '../lookbook.models';
import { LookbookVisualRow } from '../lookbook.models';
import { LOOKBOOK_RUN_ATTEMPTS } from '../lookbook.rules';
import { LookbookService } from '../lookbook.service';
import { busyEntryIds, emptyVisualDraft, imageCount, isGroupOn } from '../lookbook.visual.rules';
import { pendingEntryIds, selectedEntries, toggleEntry } from '../lookbook.visual.rules';
import { visualGroupsOf, withGroup } from '../lookbook.visual.rules';
import { LookbookVisualService } from '../lookbook.visual.service';

function toNumberOption(value: number): SegmentOption {
  return { value: String(value), label: String(value) };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lookbook-visual-dialog',
  imports: [Button, Icon, Segments, CoreModule],
  templateUrl: './visual.dialog.html',
  host: { 'data-testid': 'lookbook-visual-dialog' },
})
export class LookbookVisualDialog {
  private readonly dialogs = inject(LookbookDialogsService);
  private readonly visual = inject(LookbookVisualService);
  private readonly lookbook = inject(LookbookService);
  private readonly pipelines = inject(PipelineContextService);
  private readonly projects = inject(ProjectContextService);
  private readonly novels = inject(NovelContextService);

  readonly attemptOptions = LOOKBOOK_RUN_ATTEMPTS.map(toNumberOption);
  readonly draft = signal<LookbookVisualDraft>(emptyVisualDraft());
  readonly starting = signal(false);
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly open = computed(this.buildOpen.bind(this));
  readonly project = computed(this.buildProject.bind(this));
  readonly novelName = computed(this.buildNovelName.bind(this));
  readonly busy = computed(this.buildBusy.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly entryCount = computed(this.buildEntryCount.bind(this));
  readonly selected = computed(this.buildSelected.bind(this));
  readonly images = computed(this.buildImages.bind(this));
  readonly canStart = computed(this.buildCanStart.bind(this));

  constructor() {
    effect(this.prepareOnOpen.bind(this));
  }

  count(value: number): string {
    return formatCount(value);
  }

  isOn(row: LookbookVisualRow): boolean {
    return this.draft().entryIds.includes(row.entry.id);
  }

  isGroupOn(group: LookbookVisualGroup): boolean {
    return isGroupOn(this.draft().entryIds, group);
  }

  close(): void {
    this.dialogs.closeVisual();
  }

  onEntry(row: LookbookVisualRow): void {
    this.patch({ entryIds: toggleEntry(this.draft().entryIds, row.entry.id) });
  }

  onGroup(group: LookbookVisualGroup, event: Event): void {
    this.patch({ entryIds: withGroup(this.draft().entryIds, group, fieldChecked(event)) });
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
    const started = await this.visual.start(projectId, this.draft());
    this.starting.set(false);
    if (started) {
      this.close();
    }
  }

  private patch(change: Partial<LookbookVisualDraft>): void {
    this.draft.set({ ...this.draft(), ...change });
  }

  private prepareOnOpen(): void {
    const projectId = this.projectId();
    if (projectId !== null) {
      untracked(this.prepare.bind(this, projectId));
    }
  }

  private async prepare(projectId: number): Promise<void> {
    this.draft.set(emptyVisualDraft());
    this.starting.set(false);
    await this.lookbook.ensureLoaded(projectId);
    const pending = pendingEntryIds(this.lookbook.bookOf(projectId), this.busy());
    this.patch({ entryIds: pending });
  }

  private buildProjectId(): number | null {
    return this.dialogs.visual()?.projectId ?? null;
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

  private buildBusy(): string[] {
    const projectId = this.projectId();
    return projectId === null ? [] : busyEntryIds(this.pipelines.running(), projectId);
  }

  private buildGroups(): LookbookVisualGroup[] {
    const projectId = this.projectId();
    return projectId === null ? [] : visualGroupsOf(this.lookbook.bookOf(projectId), this.busy());
  }

  private buildEntryCount(): number {
    const projectId = this.projectId();
    return projectId === null ? 0 : this.lookbook.bookOf(projectId).entries.length;
  }

  private buildSelected(): LookbookEntry[] {
    const projectId = this.projectId();
    return projectId === null ? [] : selectedEntries(this.lookbook.bookOf(projectId), this.draft());
  }

  private buildImages(): number {
    return imageCount(this.selected());
  }

  private buildCanStart(): boolean {
    return this.selected().length > 0 && !this.starting();
  }
}
