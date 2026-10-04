import { ChapterRow } from '@services/models/novel.models';
import { ProjectModuleId } from '@services/models/project.models';
import { WorkflowCell, WorkflowChapter, WorkflowMode } from '@services/models/workflow.models';
import { WorkflowNarration, WorkflowOrder } from '@services/models/workflow.models';
import { WorkflowRun, WorkflowStepId, WorkflowTemplateId } from '@services/models/workflow.models';
import { LanguageKey } from '@shared/language/language.models';

export type WorkflowView = 'gallery' | 'compose' | 'run';

export type WorkflowStage = 'audio' | 'storybook';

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
  order: WorkflowOrder;
  maxAttempts: number;
  steps: WorkflowStepId[];
  beatSeconds: number;
  narration: WorkflowNarration;
  heading: boolean;
  pause: boolean;
  gates: WorkflowStepId[];
}

export interface WorkflowCellRef {
  chapterId: string;
  step: WorkflowStepId;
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
  deliverables: number;
}

export interface WorkflowMatrixRow {
  chapter: WorkflowChapter;
  cells: WorkflowCell[];
}

export interface WorkflowStageSpan {
  stage: WorkflowStageDef;
  span: number;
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
