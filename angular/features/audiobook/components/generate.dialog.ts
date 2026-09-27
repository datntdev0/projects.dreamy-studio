import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { RangeFields } from '@components/range-fields';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldChecked } from '@shared/utils/dom';
import { rangeText } from '@shared/utils/format';

import { GenerateChapter, GenerateGroup, GeneratePlan } from '../audiobook.models';
import { AudiobookDialogBase } from './audiobook.dialog.base';
import { AudiobookInspectorLabels } from './inspector.labels';

type GenerateMode = 'missing' | 'range' | 'all';

const MODES: GenerateMode[] = ['missing', 'range', 'all'];

function isSelectable(chapter: GenerateChapter): boolean {
  return !chapter.blocked && chapter.total > 0;
}

function isMissing(chapter: GenerateChapter): boolean {
  return chapter.total > 0 && !chapter.complete;
}

function isBlocked(chapter: GenerateChapter): boolean {
  return chapter.blocked;
}

function unitIdOf(chapter: GenerateChapter): string {
  return chapter.unit.id;
}

function unitNoOf(chapter: GenerateChapter): number {
  return chapter.unit.no;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-generate-dialog',
  imports: [Button, Icon, ModeOption, RangeFields, CoreModule],
  templateUrl: './generate.dialog.html',
  host: { 'data-testid': 'audiobook-generate-dialog' },
})
export class AudiobookGenerateDialog extends AudiobookDialogBase {
  private readonly projects = inject(ProjectContextService);
  readonly labels = inject(AudiobookInspectorLabels);

  readonly modes = MODES;
  readonly mode = signal<GenerateMode>('range');
  readonly from = signal(1);
  readonly to = signal(1);
  readonly overwrite = signal(false);
  readonly chapters = computed(this.buildChapters.bind(this));
  readonly missing = computed(this.buildMissing.bind(this));
  readonly firstNo = computed(this.buildFirstNo.bind(this));
  readonly lastNo = computed(this.buildLastNo.bind(this));
  readonly scope = computed(this.buildScope.bind(this));
  readonly skipped = computed(this.buildSkipped.bind(this));
  readonly plan = computed(this.buildPlan.bind(this));
  readonly canRun = computed(this.buildCanRun.bind(this));
  readonly introHtml = computed(this.buildIntroHtml.bind(this));
  readonly estimateHtml = computed(this.buildEstimateHtml.bind(this));

  constructor() {
    super('generate');
    effect(this.resetSelection.bind(this));
  }

  groupKey(group: GenerateGroup): LanguageKey {
    return group.billing === 'paid'
      ? 'audiobook.dialog.generate.cloudPaid'
      : 'audiobook.dialog.generate.cloudFree';
  }

  modeKey(mode: GenerateMode): LanguageKey {
    return `audiobook.dialog.generate.mode.${mode}`;
  }

  rangeOf(chapters: GenerateChapter[]): string {
    return rangeText(chapters.map(unitNoOf));
  }

  onMode(mode: GenerateMode): void {
    this.mode.set(mode);
    if (mode === 'missing') {
      this.overwrite.set(false);
    }
  }

  onFrom(event: Event): void {
    const field = event.target as HTMLInputElement;
    const value = this.clampNo(field.value, this.from());
    field.value = String(value);
    this.mode.set('range');
    this.from.set(value);
    this.to.set(Math.max(this.to(), value));
  }

  onTo(event: Event): void {
    const field = event.target as HTMLInputElement;
    const value = this.clampNo(field.value, this.to());
    field.value = String(value);
    this.mode.set('range');
    this.to.set(value);
    this.from.set(Math.min(this.from(), value));
  }

  setOverwrite(event: Event): void {
    this.overwrite.set(fieldChecked(event));
  }

  async generate(): Promise<void> {
    const projectId = this.projectId();
    const plan = this.plan();
    if (projectId === null || plan === null || !this.canRun()) {
      return;
    }
    const name = this.projects.projectById(projectId)?.name ?? '';
    const overwrite = this.overwrite();
    this.close();
    this.toasts.show(
      this.languageService.translate('audiobook.dialog.generate.started', { name }),
      'info',
    );
    await this.audiobook.generate(projectId, plan.unitIds, overwrite);
  }

  private clampNo(raw: string, fallback: number): number {
    const value = Number.parseInt(raw, 10);
    if (Number.isNaN(value)) {
      return fallback;
    }
    return Math.min(this.lastNo(), Math.max(this.firstNo(), value));
  }

  private resetSelection(): void {
    if (this.projectId() !== null) {
      untracked(this.selectCurrent.bind(this));
    }
  }

  private selectCurrent(): void {
    const current = this.ctx()?.unit?.no ?? null;
    this.overwrite.set(false);
    if (current !== null) {
      this.from.set(current);
      this.to.set(current);
      this.mode.set('range');
      return;
    }
    this.from.set(this.firstNo());
    this.to.set(this.lastNo());
    this.mode.set(this.missing().length > 0 ? 'missing' : 'all');
  }

  private buildChapters(): GenerateChapter[] {
    const projectId = this.projectId();
    return projectId === null ? [] : this.audiobook.generateChaptersOf(projectId);
  }

  private buildMissing(): GenerateChapter[] {
    return this.chapters().filter(isMissing);
  }

  private buildFirstNo(): number {
    const numbers = this.chapters().map(unitNoOf);
    return numbers.length > 0 ? Math.min(...numbers) : 1;
  }

  private buildLastNo(): number {
    const numbers = this.chapters().map(unitNoOf);
    return numbers.length > 0 ? Math.max(...numbers) : 1;
  }

  private buildScope(): GenerateChapter[] {
    const mode = this.mode();
    if (mode === 'missing') {
      return this.missing();
    }
    if (mode === 'all') {
      return this.chapters();
    }
    return this.chapters().filter(this.isInRange.bind(this));
  }

  private isInRange(chapter: GenerateChapter): boolean {
    return chapter.unit.no >= this.from() && chapter.unit.no <= this.to();
  }

  private buildSkipped(): GenerateChapter[] {
    return this.scope().filter(isBlocked);
  }

  private buildPlan(): GeneratePlan | null {
    const projectId = this.projectId();
    const ids = this.scope().filter(isSelectable).map(unitIdOf);
    return projectId === null
      ? null
      : this.audiobook.generatePlanOf(projectId, ids, this.overwrite());
  }

  private buildCanRun(): boolean {
    const plan = this.plan();
    if (!plan || plan.unitIds.length === 0) {
      return false;
    }
    return plan.segments > 0;
  }

  private buildIntroHtml(): string {
    const plan = this.plan();
    if (!plan) {
      return '';
    }
    const count = this.languageService.translate('audiobook.dialog.generate.count', {
      count: plan.segments,
    });
    return this.boldHtml(this.introKey(plan), { regen: plan.regenerated }, 'count', count);
  }

  private introKey(plan: GeneratePlan): LanguageKey {
    if (this.overwrite()) {
      return 'audiobook.dialog.generate.introOverwrite';
    }
    return plan.regenerated > 0
      ? 'audiobook.dialog.generate.introRegen'
      : 'audiobook.dialog.generate.intro';
  }

  private buildEstimateHtml(): string {
    const plan = this.plan();
    if (!plan) {
      return '';
    }
    const cost =
      plan.cost > 0
        ? this.labels.money(plan.cost)
        : this.languageService.translate('audiobook.dialog.generate.noCost');
    return this.boldHtml('audiobook.dialog.generate.estimate', {}, 'cost', cost);
  }
}
