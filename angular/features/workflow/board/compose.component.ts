import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { ModeOption } from '@components/mode-option';
import { Picker, PickerOption } from '@components/picker';
import { RangeFields } from '@components/range-fields';
import { SegmentOption, Segments } from '@components/segments';
import { ProjectSummary } from '@services/models/project.models';
import { WorkflowMode, WorkflowNarration, WorkflowStepId } from '@services/models/workflow.models';
import { WorkflowLookbookKind } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { fieldChecked, fieldValue } from '@shared/utils/dom';
import { durationText, formatCount, rangeText } from '@shared/utils/format';

import { WorkflowEngine, WorkflowScope, WorkflowStageDef } from '../workflow.models';
import { WorkflowStageState } from '../workflow.models';
import { WorkflowStepDef } from '../workflow.models';
import { BEAT_SECONDS, draftSteps, LLM_TOKENS_PER_WORD, stageSteps } from '../workflow.rules';
import { stageState, stepDef, stepsUsing, toggleStage, toggleStep } from '../workflow.rules';
import { LOOKBOOK_ENTRIES_PER_CHAPTER, TTS_CHARS_PER_WORD } from '../workflow.rules';
import { WORDS_PER_MINUTE, WORKFLOW_ENGINE_HINT_KEYS } from '../workflow.rules';
import { WORKFLOW_ENGINE_KEYS } from '../workflow.rules';
import { toggleLookbookKind, usesLookbook } from '../workflow.rules';
import { WORKFLOW_LOOKBOOK_KIND_KEYS, WORKFLOW_LOOKBOOK_KINDS } from '../workflow.rules';
import { WORKFLOW_ENGINES, WORKFLOW_MODE_HINT_KEYS, WORKFLOW_MODE_KEYS } from '../workflow.rules';
import { WORKFLOW_MODES, WORKFLOW_SCOPES, WORKFLOW_STAGES } from '../workflow.rules';
import { MAX_ATTEMPTS, WORKFLOW_NARRATION_KEYS, WORKFLOW_NARRATIONS } from '../workflow.rules';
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
  imports: [Icon, ModeOption, Picker, RangeFields, Segments, CoreModule],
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
  readonly lookbookKinds = WORKFLOW_LOOKBOOK_KINDS;
  readonly narrationOptions = computed(this.buildNarrationOptions.bind(this));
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

  onAttempts(value: string): void {
    this.workflows.updateDraft({ maxAttempts: Number(value) });
  }

  onNarration(value: string): void {
    this.workflows.updateDraft({ narration: value as WorkflowNarration });
  }

  onHeading(event: Event): void {
    this.workflows.updateDraft({ heading: fieldChecked(event) });
  }

  onPause(event: Event): void {
    this.workflows.updateDraft({ pause: fieldChecked(event) });
  }

  isKindOn(kind: WorkflowLookbookKind): boolean {
    return this.draft().lookbookKinds.includes(kind);
  }

  kindKey(kind: WorkflowLookbookKind): LanguageKey {
    return WORKFLOW_LOOKBOOK_KIND_KEYS[kind];
  }

  onKind(kind: WorkflowLookbookKind): void {
    const lookbookKinds = toggleLookbookKind(this.draft().lookbookKinds, kind);
    this.workflows.updateDraft({ lookbookKinds });
  }

  isStageOn(stage: WorkflowStageDef): boolean {
    return stageSteps(stage.id).some(this.isStepOn.bind(this));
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

  stageState(stage: WorkflowStageDef): WorkflowStageState {
    return stageState(this.draft().steps, stage.id);
  }

  isStepOn(step: WorkflowStepId): boolean {
    return this.draft().steps.includes(step);
  }

  isGated(step: WorkflowStepDef): boolean {
    const draft = this.draft();
    return draft.mode === 'checkpoint' && draft.gates.includes(step.id) && this.isStepOn(step.id);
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

  onStage(stage: WorkflowStageDef): void {
    this.workflows.updateDraft({ steps: toggleStage(this.draft().steps, stage.id) });
  }

  onStep(step: WorkflowStepId): void {
    this.workflows.updateDraft({ steps: toggleStep(this.draft().steps, step) });
  }

  onBeat(value: string): void {
    this.workflows.updateDraft({ beatSeconds: Number(value) });
  }

  onGate(step: WorkflowStepId): void {
    this.workflows.updateDraft({ gates: toggleStep(this.draft().gates, step) });
  }

  back(): void {
    this.workflows.openGallery();
  }

  start(): void {
    void this.workflows.start();
  }

  private buildNarrationOptions(): SegmentOption[] {
    return WORKFLOW_NARRATIONS.map(this.toNarrationOption.bind(this));
  }

  private toNarrationOption(narration: WorkflowNarration): SegmentOption {
    return {
      value: narration,
      label: this.language.translate(WORKFLOW_NARRATION_KEYS[narration]),
    };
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
      return translate('workflow.est.tti', {
        count: formatCount(estimate.images + estimate.lookbookImages),
      });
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
      entries: LOOKBOOK_ENTRIES_PER_CHAPTER,
    });
  }

  private buildCanStart(): boolean {
    const draft = this.draft();
    const ready = draft.projectId !== null && this.plan().run.length > 0;
    const kinds = draft.lookbookKinds.length > 0 || !usesLookbook(draftSteps(draft));
    return ready && kinds && this.stepCount() > 0 && !this.workflows.busy();
  }
}

function seqOfRow(row: { seq: number }): number {
  return row.seq;
}
