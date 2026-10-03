import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { Picker, PickerOption } from '@components/picker';
import { RangeFields } from '@components/range-fields';
import { SegmentOption, Segments } from '@components/segments';
import { ProjectSummary } from '@services/models/project.models';
import { WorkflowMode, WorkflowOrder, WorkflowStepId } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked, fieldValue } from '@shared/utils/dom';
import { durationText, formatCount, rangeText } from '@shared/utils/format';

import { WorkflowOrderDiagram } from '../_components/order-diagram.component';
import { WorkflowEngine, WorkflowScope, WorkflowStageDef } from '../workflow.models';
import { WorkflowStepDef } from '../workflow.models';
import { BEAT_SECONDS, draftSteps, LLM_TOKENS_PER_WORD, stageSteps } from '../workflow.rules';
import { stepDef, stepsUsing, toggleGate, TTS_CHARS_PER_WORD } from '../workflow.rules';
import { WORDS_PER_MINUTE, WORKFLOW_ENGINE_HINT_KEYS } from '../workflow.rules';
import { WORKFLOW_ENGINE_KEYS } from '../workflow.rules';
import { WORKFLOW_ENGINES, WORKFLOW_MODE_HINT_KEYS, WORKFLOW_MODE_KEYS } from '../workflow.rules';
import { WORKFLOW_MODES, WORKFLOW_SCOPES, WORKFLOW_STAGES } from '../workflow.rules';
import { MAX_ATTEMPTS, WORKFLOW_ORDER_HINT_KEYS, WORKFLOW_ORDER_KEYS } from '../workflow.rules';
import { WORKFLOW_ORDERS } from '../workflow.rules';
import { WorkflowService } from '../workflow.service';

interface WorkflowEngineRow {
  engine: WorkflowEngine;
  value: string;
  steps: string;
}

function toProjectOption(project: ProjectSummary): PickerOption {
  return { value: String(project.id), label: project.name, icon: 'book' };
}

function toBeatOption(seconds: number): SegmentOption {
  return { value: String(seconds), label: `${seconds}s` };
}

function toAttemptOption(count: number): SegmentOption {
  return { value: String(count), label: String(count) };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-board-compose',
  host: { 'data-testid': 'workflow-board-compose', class: 'contents' },
  imports: [Icon, ModeOption, Picker, RangeFields, Segments, CoreModule, WorkflowOrderDiagram],
  templateUrl: './compose.component.html',
})
export class WorkflowBoardCompose {
  private readonly language = inject(LanguageService);

  readonly workflows = inject(WorkflowService);

  readonly modes = WORKFLOW_MODES;
  readonly scopes = WORKFLOW_SCOPES;
  readonly stages = WORKFLOW_STAGES;
  readonly beatOptions = BEAT_SECONDS.map(toBeatOption);
  readonly attemptOptions = MAX_ATTEMPTS.map(toAttemptOption);
  readonly orders = WORKFLOW_ORDERS;
  readonly draft = this.workflows.draft;
  readonly plan = this.workflows.plan;
  readonly projectOptions = computed(this.buildProjectOptions.bind(this));
  readonly firstSeq = computed(this.buildFirstSeq.bind(this));
  readonly lastSeq = computed(this.buildLastSeq.bind(this));
  readonly stepCount = computed(this.buildStepCount.bind(this));
  readonly engineRows = computed(this.buildEngineRows.bind(this));
  readonly formula = computed(this.buildFormula.bind(this));
  readonly canStart = computed(this.buildCanStart.bind(this));

  projectValue(): string {
    const id = this.draft().projectId;
    return id === null ? '' : String(id);
  }

  attemptsValue(): string {
    return String(this.draft().maxAttempts);
  }

  orderKey(order: WorkflowOrder): LanguageKey {
    return WORKFLOW_ORDER_KEYS[order];
  }

  orderHintKey(order: WorkflowOrder): LanguageKey {
    return WORKFLOW_ORDER_HINT_KEYS[order];
  }

  onOrder(order: WorkflowOrder): void {
    this.workflows.updateDraft({ order });
  }

  onAttempts(value: string): void {
    this.workflows.updateDraft({ maxAttempts: Number(value) });
  }

  beatValue(): string {
    return String(this.draft().beatSeconds);
  }

  count(value: number): string {
    return formatCount(value);
  }

  rangeOf(seqs: number[]): string {
    return rangeText(seqs);
  }

  runSeqs(): number[] {
    return this.plan().run.map(seqOfRow);
  }

  runWords(): number {
    return this.workflows.estimate().words;
  }

  scopeKey(scope: WorkflowScope): LanguageKey {
    return `workflow.scope.${scope}`;
  }

  modeKey(mode: WorkflowMode): LanguageKey {
    return WORKFLOW_MODE_KEYS[mode];
  }

  modeHintKey(mode: WorkflowMode): LanguageKey {
    return WORKFLOW_MODE_HINT_KEYS[mode];
  }

  engineKey(engine: WorkflowEngine): LanguageKey {
    return WORKFLOW_ENGINE_KEYS[engine];
  }

  engineHintKey(engine: WorkflowEngine): LanguageKey {
    return WORKFLOW_ENGINE_HINT_KEYS[engine];
  }

  stepsOf(stage: WorkflowStageDef): WorkflowStepDef[] {
    return stageSteps(stage.id).map(stepDef);
  }

  isStageOn(stage: WorkflowStageDef): boolean {
    return !stage.optional || this.draft().storybook;
  }

  isGated(step: WorkflowStepDef): boolean {
    return this.draft().mode === 'checkpoint' && this.draft().gates.includes(step.id);
  }

  onProject(value: string): void {
    void this.workflows.setProject(Number(value));
  }

  onScope(scope: WorkflowScope): void {
    this.workflows.updateDraft({ scope });
  }

  onFrom(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = String(this.workflows.setFrom(Number(fieldValue(event))));
  }

  onTo(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = String(this.workflows.setTo(Number(fieldValue(event))));
  }

  onOverwrite(event: Event): void {
    this.workflows.updateDraft({ overwrite: fieldChecked(event) });
  }

  onMode(mode: WorkflowMode): void {
    this.workflows.updateDraft({ mode });
  }

  onStorybook(event: Event): void {
    this.workflows.updateDraft({ storybook: fieldChecked(event) });
  }

  onBeat(value: string): void {
    this.workflows.updateDraft({ beatSeconds: Number(value) });
  }

  onGate(step: WorkflowStepId): void {
    this.workflows.updateDraft({ gates: toggleGate(this.draft().gates, step) });
  }

  cancel(): void {
    this.workflows.openGallery();
  }

  start(): void {
    void this.workflows.start();
  }

  private buildProjectOptions(): PickerOption[] {
    return this.workflows.projects().map(toProjectOption);
  }

  private buildFirstSeq(): number {
    return this.workflows.draftChapters()[0]?.seq ?? 1;
  }

  private buildLastSeq(): number {
    const rows = this.workflows.draftChapters();
    return rows[rows.length - 1]?.seq ?? 1;
  }

  private buildStepCount(): number {
    return draftSteps(this.draft()).length;
  }

  private buildEngineRows(): WorkflowEngineRow[] {
    const steps = draftSteps(this.draft());
    const rows: WorkflowEngineRow[] = [];
    for (const engine of WORKFLOW_ENGINES) {
      const using = stepsUsing(engine, steps);
      if (using.length > 0) {
        rows.push({ engine, value: this.engineValue(engine), steps: this.stepNames(using) });
      }
    }
    return rows;
  }

  private engineValue(engine: WorkflowEngine): string {
    const estimate = this.workflows.estimate();
    const translate = this.language.translate.bind(this.language);
    if (engine === 'llm') {
      return translate('workflow.est.llm', { count: formatCount(estimate.llmTokens) });
    }
    if (engine === 'tts') {
      return translate('workflow.est.tts', {
        count: formatCount(estimate.ttsChars),
        duration: durationText(estimate.audioSeconds * 1000),
      });
    }
    if (engine === 'tti') {
      return translate('workflow.est.tti', { count: formatCount(estimate.images) });
    }
    return translate('workflow.est.code');
  }

  private stepNames(steps: WorkflowStepId[]): string {
    const names: string[] = [];
    for (const step of steps) {
      names.push(this.language.translate(stepDef(step).labelKey));
    }
    return names.join(', ');
  }

  private buildFormula(): string {
    return this.language.translate('workflow.est.formula', {
      wpm: WORDS_PER_MINUTE,
      chars: TTS_CHARS_PER_WORD,
      tokens: LLM_TOKENS_PER_WORD,
      beat: this.draft().beatSeconds,
    });
  }

  private buildCanStart(): boolean {
    return this.draft().projectId !== null && this.plan().run.length > 0 && !this.workflows.busy();
  }
}

function seqOfRow(row: { seq: number }): number {
  return row.seq;
}
