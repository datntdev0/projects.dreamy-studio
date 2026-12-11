import { ChapterRow } from '@services/models/novel.models';
import { ProjectSummary } from '@services/models/project.models';
import {
  WorkflowChapter,
  WorkflowDeliverable,
  WorkflowMode,
} from '@services/models/workflow.models';
import { isWorkflowActive, WorkflowRun, WorkflowRunStatus } from '@services/models/workflow.models';
import {
  WorkflowCheckLayer,
  WorkflowNarration,
  WorkflowStepId,
} from '@services/models/workflow.models';
import {
  WorkflowTask,
  WorkflowTaskState,
  WorkflowWaitReason,
} from '@services/models/workflow.models';
import { WorkflowLookbookKind } from '@services/models/workflow.models';
import { LanguageKey } from '@shared/language/language.models';

import { WorkflowCardDef, WorkflowDraft, WorkflowEngine } from './workflow.models';
import { WorkflowEstimate } from './workflow.models';
import { WorkflowPlan, WorkflowProgress, WorkflowRunGroup } from './workflow.models';
import { WorkflowScope, WorkflowStage, WorkflowStageDef } from './workflow.models';
import { WorkflowStageState, WorkflowStepDef, WorkflowStepRow } from './workflow.models';
import { WorkflowStepGroup } from './workflow.models';

export const WORDS_PER_MINUTE = 150;
export const TTS_CHARS_PER_WORD = 6;
export const LLM_TOKENS_PER_WORD = 1.4;
export const DEFAULT_BEAT_SECONDS = 8;
export const BEAT_SECONDS: number[] = [6, 8, 12, 20];
export const DESCRIPTION_BATCH_SIZE = 5;
export const LOOKBOOK_ENTRIES_PER_CHAPTER = 1;

export const WORKFLOW_SCOPES: WorkflowScope[] = ['missing', 'range', 'all'];

export const WORKFLOW_ENGINES: WorkflowEngine[] = ['llm', 'tts', 'tti', 'code'];

export const WORKFLOW_ENGINE_KEYS: Record<WorkflowEngine, LanguageKey> = {
  llm: 'workflow.engine.llm',
  tts: 'workflow.engine.tts',
  tti: 'workflow.engine.tti',
  code: 'workflow.engine.code',
};

export const WORKFLOW_ENGINE_HINT_KEYS: Record<WorkflowEngine, LanguageKey> = {
  llm: 'workflow.engine.llm.hint',
  tts: 'workflow.engine.tts.hint',
  tti: 'workflow.engine.tti.hint',
  code: 'workflow.engine.code.hint',
};

export const WORKFLOW_STEPS: Record<WorkflowStepId, WorkflowStepDef> = {
  script: {
    id: 'script',
    stage: 'audio',
    icon: 'pen',
    labelKey: 'workflow.step.script',
    hintKey: 'workflow.step.script.hint',
    module: 'scripting',
    moduleKey: 'project.module.scripting',
    engines: ['llm'],
    llmPasses: 2.3,
    gate: true,
  },
  voices: {
    id: 'voices',
    stage: 'audio',
    icon: 'voice',
    labelKey: 'workflow.step.voices',
    hintKey: 'workflow.step.voices.hint',
    module: 'audiobook',
    moduleKey: 'project.module.audiobook',
    engines: ['code'],
    llmPasses: 0,
    gate: false,
  },
  audio: {
    id: 'audio',
    stage: 'audio',
    icon: 'spectrum',
    labelKey: 'workflow.step.audio',
    hintKey: 'workflow.step.audio.hint',
    module: 'audiobook',
    moduleKey: 'project.module.audiobook',
    engines: ['tts'],
    llmPasses: 0,
    gate: false,
  },
  lookbookDescription: {
    id: 'lookbookDescription',
    stage: 'lookbook',
    icon: 'page',
    labelKey: 'workflow.step.lookbookDescription',
    hintKey: 'workflow.step.lookbookDescription.hint',
    module: 'lookbook',
    moduleKey: 'project.module.lookbook',
    engines: ['llm'],
    llmPasses: 0.2,
    gate: true,
  },
  lookbookVisual: {
    id: 'lookbookVisual',
    stage: 'lookbook',
    icon: 'user',
    labelKey: 'workflow.step.lookbookVisual',
    hintKey: 'workflow.step.lookbookVisual.hint',
    module: 'lookbook',
    moduleKey: 'project.module.lookbook',
    engines: ['tti'],
    llmPasses: 0,
    gate: true,
  },
  beats: {
    id: 'beats',
    stage: 'storybook',
    icon: 'scissors',
    labelKey: 'workflow.step.beats',
    hintKey: 'workflow.step.beats.hint',
    module: 'storyboard',
    moduleKey: 'project.module.storyboard',
    engines: ['llm', 'code'],
    llmPasses: 1.7,
    gate: false,
  },
  images: {
    id: 'images',
    stage: 'storybook',
    icon: 'image',
    labelKey: 'workflow.step.images',
    hintKey: 'workflow.step.images.hint',
    module: 'storyboard',
    moduleKey: 'project.module.storyboard',
    engines: ['code', 'tti'],
    llmPasses: 0,
    gate: true,
  },
  timeline: {
    id: 'timeline',
    stage: 'storybook',
    icon: 'film',
    labelKey: 'workflow.step.timeline',
    hintKey: 'workflow.step.timeline.hint',
    module: 'video',
    moduleKey: 'project.module.video',
    engines: ['code'],
    llmPasses: 0,
    gate: false,
  },
};

export const WORKFLOW_STAGES: WorkflowStageDef[] = [
  {
    id: 'audio',
    labelKey: 'workflow.stage.audio',
    hintKey: 'workflow.stage.audio.hint',
  },
  {
    id: 'lookbook',
    labelKey: 'workflow.stage.lookbook',
    hintKey: 'workflow.stage.lookbook.hint',
  },
  {
    id: 'storybook',
    labelKey: 'workflow.stage.storybook',
    hintKey: 'workflow.stage.storybook.hint',
  },
];

export const AUDIOBOOK_STEPS: WorkflowStepId[] = [
  'script',
  'voices',
  'audio',
  'lookbookDescription',
  'lookbookVisual',
  'beats',
  'images',
  'timeline',
];

export const WORKFLOW_CARDS: WorkflowCardDef[] = [
  {
    id: 'audiobook',
    icon: 'book',
    labelKey: 'workflow.card.audiobook',
    blurbKey: 'workflow.card.audiobook.blurb',
    available: true,
    steps: AUDIOBOOK_STEPS,
  },
  {
    id: 'recap',
    icon: 'film',
    labelKey: 'workflow.card.recap',
    blurbKey: 'workflow.card.recap.blurb',
    available: false,
    steps: [],
  },
  {
    id: 'translation',
    icon: 'lang',
    labelKey: 'workflow.card.translation',
    blurbKey: 'workflow.card.translation.blurb',
    available: false,
    steps: [],
  },
];

export const DEFAULT_MAX_ATTEMPTS = 2;
export const MAX_ATTEMPTS: number[] = [0, 1, 2, 3];

export const WORKFLOW_NARRATIONS: WorkflowNarration[] = ['narrator', 'cast'];

export const WORKFLOW_NARRATION_KEYS: Record<WorkflowNarration, LanguageKey> = {
  narrator: 'workflow.narration.narrator',
  cast: 'workflow.narration.cast',
};

export const WORKFLOW_LOOKBOOK_KINDS: WorkflowLookbookKind[] = [
  'character',
  'location',
  'artifact',
];

export const WORKFLOW_LOOKBOOK_KIND_KEYS: Record<WorkflowLookbookKind, LanguageKey> = {
  character: 'lookbook.kind.character',
  location: 'lookbook.kind.location',
  artifact: 'lookbook.kind.artifact',
};

export const WORKFLOW_WAIT_KEYS: Record<WorkflowWaitReason, LanguageKey> = {
  step: 'workflow.wait.step',
  checkpoint: 'workflow.wait.checkpoint',
  lane: 'workflow.wait.lane',
};

export const WORKFLOW_LAYER_KEYS: Record<WorkflowCheckLayer, LanguageKey> = {
  code: 'workflow.layer.code',
  llm: 'workflow.layer.llm',
  vision: 'workflow.layer.vision',
};

export const WORKFLOW_MODES: WorkflowMode[] = ['checkpoint', 'auto'];

export const WORKFLOW_MODE_KEYS: Record<WorkflowMode, LanguageKey> = {
  checkpoint: 'workflow.mode.checkpoint',
  auto: 'workflow.mode.auto',
};

export const WORKFLOW_MODE_HINT_KEYS: Record<WorkflowMode, LanguageKey> = {
  checkpoint: 'workflow.mode.checkpoint.hint',
  auto: 'workflow.mode.auto.hint',
};

export const WORKFLOW_STATUS_KEYS: Record<WorkflowRunStatus, LanguageKey> = {
  running: 'workflow.status.running',
  review: 'workflow.status.review',
  paused: 'workflow.status.paused',
  failed: 'workflow.status.failed',
  completed: 'workflow.status.completed',
  cancelled: 'workflow.status.cancelled',
};

export const WORKFLOW_STATUS_BADGES: Record<WorkflowRunStatus, string> = {
  running: 'badge-running',
  review: 'badge-warning',
  paused: '',
  failed: 'badge-danger',
  completed: 'badge-success',
  cancelled: '',
};

export const WORKFLOW_TASK_KEYS: Record<WorkflowTaskState, LanguageKey> = {
  pending: 'workflow.task.pending',
  queued: 'workflow.task.queued',
  running: 'workflow.task.running',
  verifying: 'workflow.task.verifying',
  review: 'workflow.task.review',
  done: 'workflow.task.done',
  failed: 'workflow.task.failed',
  skipped: 'workflow.task.skipped',
};

export const WORKFLOW_TASK_ICONS: Record<WorkflowTaskState, string> = {
  pending: '',
  queued: 'clock',
  running: '',
  verifying: 'shield',
  review: 'eye',
  done: 'check',
  failed: 'x',
  skipped: 'minus',
};

export function stepDef(step: WorkflowStepId): WorkflowStepDef {
  return WORKFLOW_STEPS[step];
}

export function stageDef(stage: WorkflowStage): WorkflowStageDef {
  return WORKFLOW_STAGES.find(isStageOf.bind(null, stage)) ?? WORKFLOW_STAGES[0];
}

function isStageOf(stage: WorkflowStage, def: WorkflowStageDef): boolean {
  return def.id === stage;
}

export function stageSteps(stage: WorkflowStage): WorkflowStepId[] {
  const out: WorkflowStepId[] = [];
  for (const step of AUDIOBOOK_STEPS) {
    if (WORKFLOW_STEPS[step].stage === stage) {
      out.push(step);
    }
  }
  return out;
}

export function draftSteps(draft: WorkflowDraft): WorkflowStepId[] {
  return AUDIOBOOK_STEPS.filter(isListed.bind(null, draft.steps));
}

export function stageState(steps: WorkflowStepId[], stage: WorkflowStage): WorkflowStageState {
  const own = stageSteps(stage);
  const enabled = own.filter(isListed.bind(null, steps)).length;
  if (enabled === 0) {
    return 'off';
  }
  return enabled === own.length ? 'on' : 'mixed';
}

export function toggleStage(steps: WorkflowStepId[], stage: WorkflowStage): WorkflowStepId[] {
  const own = stageSteps(stage);
  const rest = steps.filter(isUnlisted.bind(null, own));
  return stageState(steps, stage) === 'on' ? rest : [...rest, ...own];
}

function isUnlisted(steps: WorkflowStepId[], step: WorkflowStepId): boolean {
  return !steps.includes(step);
}

export function draftGates(draft: WorkflowDraft): WorkflowStepId[] {
  if (draft.mode === 'auto') {
    return [];
  }
  const steps = draftSteps(draft);
  return draft.gates.filter(isListed.bind(null, steps));
}

function isListed(steps: WorkflowStepId[], step: WorkflowStepId): boolean {
  return steps.includes(step);
}

export function defaultGates(): WorkflowStepId[] {
  const out: WorkflowStepId[] = [];
  for (const step of AUDIOBOOK_STEPS) {
    if (WORKFLOW_STEPS[step].gate) {
      out.push(step);
    }
  }
  return out;
}

export function emptyDraft(projectId: number | null): WorkflowDraft {
  return {
    projectId,
    scope: 'missing',
    fromSeq: 1,
    toSeq: 1,
    overwrite: false,
    mode: 'checkpoint',
    maxAttempts: DEFAULT_MAX_ATTEMPTS,
    steps: [...AUDIOBOOK_STEPS],
    beatSeconds: DEFAULT_BEAT_SECONDS,
    narration: 'cast',
    heading: true,
    pause: true,
    lookbookKinds: [...WORKFLOW_LOOKBOOK_KINDS],
    gates: defaultGates(),
  };
}

export function toggleStep(steps: WorkflowStepId[], step: WorkflowStepId): WorkflowStepId[] {
  return toggleItem(steps, step);
}

export function toggleLookbookKind(
  kinds: WorkflowLookbookKind[],
  kind: WorkflowLookbookKind,
): WorkflowLookbookKind[] {
  return WORKFLOW_LOOKBOOK_KINDS.filter(isKept.bind(null, toggleItem(kinds, kind)));
}

function toggleItem<T>(items: T[], item: T): T[] {
  if (items.includes(item)) {
    return items.filter(isOther.bind(null, item));
  }
  return [...items, item];
}

function isOther<T>(item: T, candidate: T): boolean {
  return candidate !== item;
}

function isKept<T>(items: T[], item: T): boolean {
  return items.includes(item);
}

export function isWorkflowProject(project: ProjectSummary): boolean {
  return !project.archived && project.template === 'audiobook' && project.novelId !== null;
}

export function clampSeq(value: number, rows: ChapterRow[]): number {
  if (rows.length === 0) {
    return 1;
  }
  const first = rows[0].seq;
  const last = rows[rows.length - 1].seq;
  return Math.min(last, Math.max(first, Math.round(value) || first));
}

function inScope(row: ChapterRow, draft: WorkflowDraft): boolean {
  if (draft.scope !== 'range') {
    return true;
  }
  const low = Math.min(draft.fromSeq, draft.toSeq);
  const high = Math.max(draft.fromSeq, draft.toSeq);
  return row.seq >= low && row.seq <= high;
}

export function planChapters(
  rows: ChapterRow[],
  covered: string[],
  busy: string[],
  draft: WorkflowDraft,
): WorkflowPlan {
  const plan: WorkflowPlan = { run: [], keep: [], busy: [], missing: [] };
  for (const row of rows) {
    const isBusy = busy.includes(row.id);
    const isCovered = covered.includes(row.id);
    if (!isBusy && !isCovered) {
      plan.missing.push(row.seq);
    }
    if (!inScope(row, draft) || (draft.scope === 'missing' && (isCovered || isBusy))) {
      continue;
    }
    if (isBusy) {
      plan.busy.push(row.seq);
    } else if (isCovered && !draft.overwrite) {
      plan.keep.push(row.seq);
    } else {
      plan.run.push(row);
    }
  }
  return plan;
}

export const WORKFLOW_SIDE_LIMITS = { min: 220, max: 480, initial: 272 };

export function coveredChapterIds(
  runs: WorkflowRun[],
  projectId: number | null,
  steps: WorkflowStepId[],
): string[] {
  const done = new Set<string>();
  for (const run of runs) {
    if (run.projectId === projectId) {
      collectDoneKeys(run, done);
    }
  }
  const out: string[] = [];
  for (const chapterId of chapterIdsOf(runs, projectId)) {
    if (steps.every(isDoneStep.bind(null, done, chapterId))) {
      out.push(chapterId);
    }
  }
  return out;
}

function collectDoneKeys(run: WorkflowRun, done: Set<string>): void {
  for (const task of run.tasks) {
    if (task.state === 'done') {
      for (const chapterId of task.scope.chapterIds) {
        done.add(coverageKey(chapterId, task.step));
      }
    }
  }
}

export function busyChapterIds(runs: WorkflowRun[], projectId: number | null): string[] {
  const out: string[] = [];
  for (const run of runs) {
    if (run.projectId === projectId && isWorkflowActive(run)) {
      for (const chapter of run.chapters) {
        out.push(chapter.id);
      }
    }
  }
  return out;
}

function chapterIdsOf(runs: WorkflowRun[], projectId: number | null): Set<string> {
  const ids = new Set<string>();
  for (const run of runs) {
    if (run.projectId === projectId) {
      for (const chapter of run.chapters) {
        ids.add(chapter.id);
      }
    }
  }
  return ids;
}

function coverageKey(chapterId: string, step: WorkflowStepId): string {
  return `${chapterId}:${step}`;
}

function isDoneStep(done: Set<string>, chapterId: string, step: WorkflowStepId): boolean {
  return done.has(coverageKey(chapterId, step));
}

export function audioSecondsOf(words: number): number {
  return Math.round((words / WORDS_PER_MINUTE) * 60);
}

export function llmPassesOf(steps: WorkflowStepId[]): number {
  let passes = 0;
  for (const step of steps) {
    passes += WORKFLOW_STEPS[step].llmPasses;
  }
  return passes;
}

export function estimateOf(rows: ChapterRow[], draft: WorkflowDraft): WorkflowEstimate {
  const steps = draftSteps(draft);
  let words = 0;
  let images = 0;
  for (const row of rows) {
    words += row.wordCount;
    if (steps.includes('images')) {
      images += Math.ceil(audioSecondsOf(row.wordCount) / draft.beatSeconds);
    }
  }
  const lookbookImages = steps.includes('lookbookVisual')
    ? rows.length * LOOKBOOK_ENTRIES_PER_CHAPTER
    : 0;
  return {
    chapters: rows.length,
    words,
    audioSeconds: audioSecondsOf(words),
    llmTokens: Math.round(words * LLM_TOKENS_PER_WORD * llmPassesOf(steps)),
    ttsChars: words * TTS_CHARS_PER_WORD,
    images,
    lookbookImages,
    deliverables: deliverablesOf(rows.length, steps, lookbookImages),
  };
}

function deliverablesOf(chapters: number, steps: WorkflowStepId[], lookbookImages: number): number {
  const perChapter = steps.filter(isPerChapterStep).length;
  const batches = steps.includes('lookbookDescription')
    ? Math.ceil(chapters / DESCRIPTION_BATCH_SIZE)
    : 0;
  return chapters * perChapter + batches + lookbookImages;
}

function isPerChapterStep(step: WorkflowStepId): boolean {
  return !isLookbookStep(step);
}

function isLookbookStep(step: WorkflowStepId): boolean {
  return WORKFLOW_STEPS[step].stage === 'lookbook';
}

export function usesLookbook(steps: WorkflowStepId[]): boolean {
  return steps.some(isLookbookStep);
}

export function stepsUsing(engine: WorkflowEngine, steps: WorkflowStepId[]): WorkflowStepId[] {
  return steps.filter(usesEngine.bind(null, engine));
}

function usesEngine(engine: WorkflowEngine, step: WorkflowStepId): boolean {
  return WORKFLOW_STEPS[step].engines.includes(engine);
}

export function runSeqs(run: WorkflowRun): number[] {
  return run.chapters.map(seqOfChapter);
}

function seqOfChapter(chapter: WorkflowChapter): number {
  return chapter.seq;
}

const STATE_PRECEDENCE: WorkflowTaskState[] = [
  'failed',
  'review',
  'running',
  'verifying',
  'queued',
  'pending',
];

export function tasksOf(run: WorkflowRun, step: WorkflowStepId): WorkflowTask[] {
  return run.tasks.filter(isTaskOfStep.bind(null, step));
}

function isTaskOfStep(step: WorkflowStepId, task: WorkflowTask): boolean {
  return task.step === step;
}

export function taskOf(
  run: WorkflowRun,
  step: WorkflowStepId | null,
  taskId: string | null,
): WorkflowTask | null {
  for (const task of run.tasks) {
    if (task.step === step && task.id === taskId) {
      return task;
    }
  }
  return null;
}

export function taskChapterId(task: WorkflowTask): string | null {
  return task.scope.chapterIds[0] ?? null;
}

function isSettledState(state: WorkflowTaskState): boolean {
  return state === 'done' || state === 'skipped';
}

function isOpenTask(task: WorkflowTask): boolean {
  return !isSettledState(task.state);
}

function isCountedTask(task: WorkflowTask): boolean {
  return task.state !== 'skipped';
}

function isInState(state: WorkflowTaskState, task: WorkflowTask): boolean {
  return task.state === state;
}

function isSkippedTask(task: WorkflowTask): boolean {
  return task.state === 'skipped';
}

export function stepState(tasks: WorkflowTask[]): WorkflowTaskState {
  if (tasks.length === 0) {
    return 'done';
  }
  if (tasks.every(isSkippedTask)) {
    return 'skipped';
  }
  const open = tasks.filter(isOpenTask);
  for (const state of STATE_PRECEDENCE) {
    if (open.some(isInState.bind(null, state))) {
      return state;
    }
  }
  return 'done';
}

function isUnplanned(planned: WorkflowStepId[], step: WorkflowStepId): boolean {
  return !planned.includes(step);
}

function taskWeight(task: WorkflowTask): number {
  if (task.state === 'done') {
    return 1;
  }
  return task.state === 'running' ? task.progress / 100 : 0;
}

function sumWeights(tasks: WorkflowTask[]): number {
  let weight = 0;
  for (const task of tasks) {
    weight += taskWeight(task);
  }
  return weight;
}

function stepRowOf(
  run: WorkflowRun,
  next: number,
  step: WorkflowStepId,
  index: number,
): WorkflowStepRow {
  const planned = run.planned.includes(step);
  const tasks = planned ? tasksOf(run, step) : [];
  const counted = tasks.filter(isCountedTask);
  const state = planned ? stepState(tasks) : 'pending';
  const done = counted.filter(isInState.bind(null, 'done')).length;
  const weight = sumWeights(counted);
  const percent = counted.length > 0 ? Math.round((weight / counted.length) * 100) : 100;
  return {
    step: WORKFLOW_STEPS[step],
    order: index + 1,
    state,
    waiting: !planned && index === next,
    tasks,
    done,
    total: counted.length,
    percent: planned ? percent : 0,
  };
}

export function stepRows(run: WorkflowRun): WorkflowStepRow[] {
  const next = isWorkflowActive(run)
    ? run.steps.findIndex(isUnplanned.bind(null, run.planned))
    : -1;
  return run.steps.map(stepRowOf.bind(null, run, next));
}

function isDoneRow(row: WorkflowStepRow): boolean {
  return row.state === 'done' || row.state === 'skipped';
}

function groupOfStage(groups: WorkflowStepGroup[], row: WorkflowStepRow): WorkflowStepGroup {
  const last = groups.at(-1);
  if (last && last.stage.id === row.step.stage) {
    return last;
  }
  const group: WorkflowStepGroup = { stage: stageDef(row.step.stage), rows: [], done: 0 };
  groups.push(group);
  return group;
}

export function stepGroups(rows: WorkflowStepRow[]): WorkflowStepGroup[] {
  const groups: WorkflowStepGroup[] = [];
  for (const row of rows) {
    const group = groupOfStage(groups, row);
    group.rows.push(row);
    group.done += isDoneRow(row) ? 1 : 0;
  }
  return groups;
}

export function runProgress(run: WorkflowRun): WorkflowProgress {
  const counted = run.tasks.filter(isCountedTask);
  const done = counted.filter(isInState.bind(null, 'done')).length;
  const total = counted.length;
  return { done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0 };
}

export function runningTask(run: WorkflowRun): WorkflowTask | null {
  return run.tasks.find(isInState.bind(null, 'running')) ?? null;
}

export function recentDeliverables(run: WorkflowRun): WorkflowDeliverable[] {
  return [...run.deliverables].sort(compareSavedNewestFirst);
}

function compareSavedNewestFirst(left: WorkflowDeliverable, right: WorkflowDeliverable): number {
  return right.savedAt.localeCompare(left.savedAt);
}

export function groupRuns(runs: WorkflowRun[]): WorkflowRunGroup[] {
  const review: WorkflowRun[] = [];
  const running: WorkflowRun[] = [];
  const recent: WorkflowRun[] = [];
  for (const run of runs) {
    if (run.status === 'review') {
      review.push(run);
    } else if (run.status === 'running' || run.status === 'paused') {
      running.push(run);
    } else {
      recent.push(run);
    }
  }
  const groups: WorkflowRunGroup[] = [
    { id: 'review', labelKey: 'workflow.group.review', runs: review },
    { id: 'running', labelKey: 'workflow.group.running', runs: running },
    { id: 'recent', labelKey: 'workflow.group.recent', runs: recent },
  ];
  return groups.filter(hasRuns);
}

function hasRuns(group: WorkflowRunGroup): boolean {
  return group.runs.length > 0;
}

export function canPause(run: WorkflowRun): boolean {
  return run.status === 'running' || run.status === 'review';
}

export function canResume(run: WorkflowRun): boolean {
  return run.status === 'paused';
}

export function canRetry(run: WorkflowRun): boolean {
  return run.status === 'failed';
}

export function canCancel(run: WorkflowRun): boolean {
  return run.status === 'running' || run.status === 'review' || run.status === 'paused';
}
