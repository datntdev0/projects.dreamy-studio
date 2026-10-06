import { ChapterRow } from '@services/models/novel.models';
import { ProjectModuleId } from '@services/models/project.models';
import { WorkflowMode, WorkflowNarration, WorkflowRun } from '@services/models/workflow.models';
import { WorkflowStepId, WorkflowTask, WorkflowTaskState } from '@services/models/workflow.models';
import { WorkflowLookbookKind, WorkflowTemplateId } from '@services/models/workflow.models';
import { LanguageKey } from '@shared/language/language.models';

export type WorkflowView = 'gallery' | 'compose' | 'run';

export type WorkflowStage = 'audio' | 'lookbook' | 'storybook';

export type WorkflowCardId = WorkflowTemplateId | 'recap' | 'translation';

export type WorkflowGroupId = 'review' | 'running' | 'recent';

export type WorkflowScope = 'missing' | 'range' | 'all';

export type WorkflowEngine = 'llm' | 'tts' | 'tti' | 'code';

export interface WorkflowStepDef {
  id: WorkflowStepId;
  stage: WorkflowStage;
  icon: string;
  labelKey: LanguageKey;
  hintKey: LanguageKey;
  module: ProjectModuleId;
  moduleKey: LanguageKey;
  engines: WorkflowEngine[];
  llmPasses: number;
  gate: boolean;
}

export interface WorkflowStageDef {
  id: WorkflowStage;
  labelKey: LanguageKey;
  hintKey: LanguageKey;
}

export type WorkflowStageState = 'on' | 'off' | 'mixed';

export interface WorkflowCardDef {
  id: WorkflowCardId;
  icon: string;
  labelKey: LanguageKey;
  blurbKey: LanguageKey;
  available: boolean;
  steps: WorkflowStepId[];
}

export interface WorkflowDraft {
  projectId: number | null;
  scope: WorkflowScope;
  fromSeq: number;
  toSeq: number;
  overwrite: boolean;
  mode: WorkflowMode;
  maxAttempts: number;
  steps: WorkflowStepId[];
  beatSeconds: number;
  narration: WorkflowNarration;
  heading: boolean;
  pause: boolean;
  lookbookKinds: WorkflowLookbookKind[];
  gates: WorkflowStepId[];
}

export interface WorkflowPlan {
  run: ChapterRow[];
  keep: number[];
  busy: number[];
  missing: number[];
}

export interface WorkflowEstimate {
  chapters: number;
  words: number;
  audioSeconds: number;
  llmTokens: number;
  ttsChars: number;
  images: number;
  lookbookImages: number;
  deliverables: number;
}

export interface WorkflowStepRow {
  step: WorkflowStepDef;
  order: number;
  state: WorkflowTaskState;
  waiting: boolean;
  tasks: WorkflowTask[];
  done: number;
  total: number;
  percent: number;
}

export interface WorkflowStepGroup {
  stage: WorkflowStageDef;
  rows: WorkflowStepRow[];
  done: number;
}

export interface WorkflowRunGroup {
  id: WorkflowGroupId;
  labelKey: LanguageKey;
  runs: WorkflowRun[];
}

export interface WorkflowProgress {
  done: number;
  total: number;
  percent: number;
}
