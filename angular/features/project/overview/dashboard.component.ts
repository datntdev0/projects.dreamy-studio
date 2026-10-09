import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { Cover } from '@components/cover';
import { Icon } from '@components/icon';
import { TabsService } from '@layout/tabs.service';
import { NovelSummary } from '@services/models/novel.models';
import { ProjectModuleState, ProjectSummary } from '@services/models/project.models';
import { toProjectError } from '@services/models/project.models';
import { NovelContextService } from '@services/novel-context.service';
import { AudiobookContextService } from '@services/production-audiobook-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { checkCoverFile, prepareCover } from '@shared/utils/cover';
import { durationText } from '@shared/utils/format';

import { ProjectThumb } from '../_components/thumb.component';
import { ProjectLabels } from '../project.labels';
import { ProjectModuleRow, ProjectModuleStage } from '../project.models';
import { doneModuleCount, enabledModuleStates } from '../project.rules';
import { moduleBadgeClass, moduleFraction, moduleRows } from '../project.rules';
import { moduleStateKey, PROJECT_MODULE_STAGES, projectPercent } from '../project.rules';
import { stageModuleRows } from '../project.rules';
import { ProjectService } from '../project.service';

export interface ProjectOverviewMetric {
  id: string;
  icon: string;
  labelKey: LanguageKey;
  value: string;
  note: string;
}

export interface ProjectOverviewStage {
  id: ProjectModuleStage;
  labelKey: LanguageKey;
  done: number;
  rows: ProjectModuleRow[];
}

const UNMEASURED = '--';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-project-overview-dashboard',
  imports: [Cover, Icon, CoreModule, ProjectThumb],
  templateUrl: './dashboard.component.html',
  host: { 'data-testid': 'project-overview-dashboard' },
})
export class ProjectOverviewDashboard {
  private readonly projects = inject(ProjectService);
  private readonly novels = inject(NovelContextService);
  private readonly audiobooks = inject(AudiobookContextService);
  private readonly tabs = inject(TabsService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  readonly labels = inject(ProjectLabels);

  readonly project = input.required<ProjectSummary>();
  readonly projectId = computed(this.buildProjectId.bind(this));
  readonly hasCover = computed(this.buildHasCover.bind(this));
  readonly novel = computed(this.findNovel.bind(this));
  readonly novelCover = computed(this.buildNovelCover.bind(this));
  readonly sourceNote = computed(this.buildSourceNote.bind(this));
  readonly rows = computed(this.buildRows.bind(this));
  readonly doneCount = computed(this.countDone.bind(this));
  readonly nextRow = computed(this.findNextRow.bind(this));
  readonly staleRows = computed(this.buildStaleRows.bind(this));
  readonly metrics = computed(this.buildMetrics.bind(this));
  readonly stages = computed(this.buildStages.bind(this));

  constructor() {
    effect(this.ensureData.bind(this));
    effect(this.syncImageCount.bind(this));
  }

  open(row: ProjectModuleRow): void {
    this.tabs.openModule(this.project().id, this.project().name, row.module.id);
  }

  coverKey(): LanguageKey {
    return this.hasCover() ? 'common.changeCover' : 'common.chooseCover';
  }

  async onCoverFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    const check = checkCoverFile(file);
    if (check === 'notImage') {
      this.toasts.show(this.languageService.translate('novel.toast.notImage'), 'warning');
    } else if (check === 'tooLarge') {
      this.toasts.show(this.languageService.translate('novel.toast.imageTooLarge'), 'warning');
    } else {
      await this.applyCover(file);
    }
  }

  async clearCover(): Promise<void> {
    try {
      await this.projects.clearCover(this.projectId());
      this.toasts.show(this.languageService.translate('project.toast.coverRemoved'));
    } catch (cause) {
      this.fail(cause);
    }
  }

  continueLabel(row: ProjectModuleRow): string {
    const module = this.languageService.translate(row.module.labelKey);
    return this.languageService.translate('project.overview.continue', { module });
  }

  attentionTitle(row: ProjectModuleRow): string {
    const module = this.languageService.translate(row.module.labelKey);
    return this.languageService.translate('home.attention.module', { module });
  }

  stateKey(row: ProjectModuleRow): LanguageKey {
    return moduleStateKey(row.state.state);
  }

  badgeClass(row: ProjectModuleRow): string {
    return moduleBadgeClass(row.state.state);
  }

  percentOf(row: ProjectModuleRow): number {
    return Math.round(moduleFraction(row.state) * 100);
  }

  private buildProjectId(): number {
    return this.project().id;
  }

  private buildHasCover(): boolean {
    return this.projects.coverUrl(this.projectId()) !== null;
  }

  private async applyCover(file: File): Promise<void> {
    let dataUrl: string;
    try {
      dataUrl = await prepareCover(file);
    } catch {
      this.toasts.show(this.languageService.translate('novel.toast.imageUnreadable'), 'warning');
      return;
    }
    try {
      await this.projects.setCover(this.projectId(), dataUrl);
      this.toasts.show(this.languageService.translate('common.coverChanged'));
    } catch (cause) {
      this.fail(cause);
    }
  }

  private fail(cause: unknown): void {
    const detail = toProjectError(cause).detail;
    this.toasts.show(this.languageService.translate('common.errorGeneric', { detail }), 'danger');
  }

  private findNovel(): NovelSummary | undefined {
    const project = this.project();
    if (project.novelId === null || project.novelMissing) return undefined;
    return this.novels.novelById(project.novelId);
  }

  private buildNovelCover(): string {
    const novel = this.novel();
    return novel ? (this.novels.coverUrl(novel) ?? '') : '';
  }

  private buildSourceNote(): string {
    const project = this.project();
    if (project.novelId === null) {
      return this.languageService.translate('project.overview.sourceNone');
    }
    return this.languageService.translate(
      project.srcKind === 'translation'
        ? 'project.overview.sourceTranslation'
        : 'project.overview.sourceOriginal',
    );
  }

  private buildRows(): ProjectModuleRow[] {
    return moduleRows(this.project().template, this.projects.moduleStates(this.project().id));
  }

  private countDone(): number {
    return doneModuleCount(this.rows().map(toState));
  }

  private findNextRow(): ProjectModuleRow | null {
    return this.rows().find(isPending) ?? null;
  }

  private buildStaleRows(): ProjectModuleRow[] {
    return this.rows().filter(isStale);
  }

  private enabledStates(): ProjectModuleState[] {
    return enabledModuleStates(this.project(), this.projects.moduleStates(this.project().id));
  }

  private buildMetrics(): ProjectOverviewMetric[] {
    const states = this.enabledStates();
    const translate = this.languageService.translate.bind(this.languageService);
    return [
      {
        id: 'progress',
        icon: 'check-circle',
        labelKey: 'common.progress',
        value: `${projectPercent(states)}%`,
        note: translate('project.overview.modulesDone', {
          done: doneModuleCount(states),
          total: states.length,
        }),
      },
      this.audioMetric(),
      this.imageMetric(),
      this.unmeasured('video', 'film', 'project.overview.video', 'project.overview.videoNote'),
    ];
  }

  private audioMetric(): ProjectOverviewMetric {
    const stats = this.audiobooks.statsOf(this.project().id);
    if (!stats) {
      return this.unmeasured('audio', 'music', 'common.audio', 'project.overview.audioPending');
    }
    return {
      id: 'audio',
      icon: 'music',
      labelKey: 'common.audio',
      value: String(stats.clips),
      note: this.languageService.translate('project.overview.audioNote', {
        duration: durationText(Math.round(stats.seconds) * 1000),
      }),
    };
  }

  private imageMetric(): ProjectOverviewMetric {
    const count = this.projects.imageCountOf(this.projectId());
    return {
      id: 'images',
      icon: 'image',
      labelKey: 'project.overview.images',
      value: count === null ? UNMEASURED : String(count),
      note: this.languageService.translate('project.overview.imagesNote'),
    };
  }

  private syncImageCount(): void {
    void this.projects.refreshImageCount(this.projectId());
  }

  private unmeasured(
    id: string,
    icon: string,
    labelKey: LanguageKey,
    noteKey: LanguageKey,
  ): ProjectOverviewMetric {
    return { id, icon, labelKey, value: UNMEASURED, note: this.languageService.translate(noteKey) };
  }

  private buildStages(): ProjectOverviewStage[] {
    const stages: ProjectOverviewStage[] = [];
    for (const stage of PROJECT_MODULE_STAGES) {
      const rows = stageModuleRows(this.rows(), stage);
      if (rows.length > 0) {
        stages.push({
          id: stage,
          labelKey: `project.module.stage.${stage}`,
          done: doneModuleCount(rows.map(toState)),
          rows,
        });
      }
    }
    return stages;
  }

  private ensureData(): void {
    void this.projects.ensureModules(this.project().id);
    void this.audiobooks.ensureLoaded(this.project().id);
    const novel = this.novel();
    if (novel) {
      this.novels.ensureCover(novel);
    }
  }
}

function toState(row: ProjectModuleRow): ProjectModuleState {
  return row.state;
}

function isPending(row: ProjectModuleRow): boolean {
  return row.module.implemented && row.state.state !== 'done';
}

function isStale(row: ProjectModuleRow): boolean {
  return row.state.state === 'stale';
}
