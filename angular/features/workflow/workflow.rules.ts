import { ChapterRow } from '@services/models/novel.models';
import { ProjectSummary } from '@services/models/project.models';
import { WorkflowCell, WorkflowCellState, WorkflowChapter } from '@services/models/workflow.models';
import { WorkflowDeliverable, WorkflowMode, WorkflowRun } from '@services/models/workflow.models';
import { isWorkflowActive, WorkflowRunStatus } from '@services/models/workflow.models';
import { WorkflowCheckLayer, WorkflowOrder } from '@services/models/workflow.models';
import { WorkflowNarration, WorkflowStepId } from '@services/models/workflow.models';
import { WorkflowWaitReason } from '@services/models/workflow.models';
import { LanguageKey } from '@shared/language/language.models';

import { WorkflowCardDef, WorkflowDraft, WorkflowEngine } from './workflow.models';
import { WorkflowEstimate } from './workflow.models';
import { WorkflowMatrixRow, WorkflowPlan, WorkflowScope } from './workflow.models';
import { WorkflowProgress, WorkflowRunGroup, WorkflowStage } from './workflow.models';
import { WorkflowStageDef, WorkflowStageSpan, WorkflowStageState } from './workflow.models';
import { WorkflowStepDef } from './workflow.models';

export const WORDS_PER_MINUTE = 150;
export const TTS_CHARS_PER_WORD = 6;
export const LLM_TOKENS_PER_WORD = 1.4;
export const DEFAULT_BEAT_SECONDS = 8;
export const BEAT_SECONDS: number[] = [6, 8, 12, 20];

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
  lookbook: {
    id: 'lookbook',
    stage: 'storybook',
    icon: 'user',
    labelKey: 'workflow.step.lookbook',
    hintKey: 'workflow.step.lookbook.hint',
    module: 'lookbook',
    moduleKey: 'project.module.lookbook',
    engines: ['llm', 'tti'],
    llmPasses: 1,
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
    id: 'storybook',
    labelKey: 'workflow.stage.storybook',
    hintKey: 'workflow.stage.storybook.hint',
  },
];

export const AUDIOBOOK_STEPS: WorkflowStepId[] = [
  'script',
  'voices',
  'audio',
  'lookbook',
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

export const WORKFLOW_ORDERS: WorkflowOrder[] = ['pipelined', 'chapter', 'step'];

export const WORKFLOW_NARRATIONS: WorkflowNarration[] = ['narrator', 'cast'];

export const WORKFLOW_NARRATION_KEYS: Record<WorkflowNarration, LanguageKey> = {
  narrator: 'workflow.narration.narrator',
  cast: 'workflow.narration.cast',
};

export const WORKFLOW_ORDER_KEYS: Record<WorkflowOrder, LanguageKey> = {
  pipelined: 'workflow.order.pipelined',
  chapter: 'workflow.order.chapter',
  step: 'workflow.order.step',
};

export const WORKFLOW_ORDER_HINT_KEYS: Record<WorkflowOrder, LanguageKey> = {
  pipelined: 'workflow.order.pipelined.hint',
  chapter: 'workflow.order.chapter.hint',
  step: 'workflow.order.step.hint',
};

export const WORKFLOW_WAIT_KEYS: Record<WorkflowWaitReason, LanguageKey> = {
  previous: 'workflow.wait.previous',
  checkpoint: 'workflow.wait.checkpoint',
  lane: 'workflow.wait.lane',
  chapter: 'workflow.wait.chapter',
  step: 'workflow.wait.step',
};

export const WORKFLOW_LAYER_KEYS: Record<WorkflowCheckLayer, LanguageKey> = {
  code: 'workflow.layer.code',
  llm: 'workflow.layer.llm',
  vision: 'workflow.layer.vision',
};

const DIAGRAM_SIZE = 3;

export function orderDiagram(order: WorkflowOrder): number[][] {
  const rows: number[][] = [];
  for (let row = 0; row < DIAGRAM_SIZE; row++) {
    const cells: number[] = [];
    for (let column = 0; column < DIAGRAM_SIZE; column++) {
      cells.push(diagramSlot(order, row, column));
    }
    rows.push(cells);
  }
  return rows;
}

function diagramSlot(order: WorkflowOrder, row: number, column: number): number {
  if (order === 'chapter') {
    return row * DIAGRAM_SIZE + column + 1;
  }
  if (order === 'step') {
    return column * DIAGRAM_SIZE + row + 1;
  }
  return row + column + 1;
}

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

export const WORKFLOW_CELL_KEYS: Record<WorkflowCellState, LanguageKey> = {
  pending: 'workflow.cell.pending',
  queued: 'workflow.cell.queued',
  running: 'workflow.cell.running',
  verifying: 'workflow.cell.verifying',
  review: 'workflow.cell.review',
  done: 'workflow.cell.done',
  failed: 'workflow.cell.failed',
  skipped: 'workflow.cell.skipped',
};

export const WORKFLOW_CELL_ICONS: Record<WorkflowCellState, string> = {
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
  return stage === 'audio' ? WORKFLOW_STAGES[0] : WORKFLOW_STAGES[1];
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
    order: 'pipelined',
    maxAttempts: DEFAULT_MAX_ATTEMPTS,
    steps: [...AUDIOBOOK_STEPS],
    beatSeconds: DEFAULT_BEAT_SECONDS,
    narration: 'cast',
    heading: true,
    pause: true,
    gates: defaultGates(),
  };
}

export function toggleStep(steps: WorkflowStepId[], step: WorkflowStepId): WorkflowStepId[] {
  if (steps.includes(step)) {
    return steps.filter(isOtherStep.bind(null, step));
  }
  return [...steps, step];
}

function isOtherStep(step: WorkflowStepId, candidate: WorkflowStepId): boolean {
  return candidate !== step;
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
      for (const cell of run.cells) {
        if (cell.state === 'done') {
          done.add(cellKey(cell.chapterId, cell.step));
        }
      }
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

function cellKey(chapterId: string, step: WorkflowStepId): string {
  return `${chapterId}:${step}`;
}

function isDoneStep(done: Set<string>, chapterId: string, step: WorkflowStepId): boolean {
  return done.has(cellKey(chapterId, step));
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
  return {
    chapters: rows.length,
    words,
    audioSeconds: audioSecondsOf(words),
    llmTokens: Math.round(words * LLM_TOKENS_PER_WORD * llmPassesOf(steps)),
    ttsChars: words * TTS_CHARS_PER_WORD,
    images,
    deliverables: rows.length * steps.length,
  };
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

export function cellOf(run: WorkflowRun, chapterId: string, step: WorkflowStepId): WorkflowCell {
  for (const cell of run.cells) {
    if (cell.chapterId === chapterId && cell.step === step) {
      return cell;
    }
  }
  return {
    chapterId,
    step,
    state: 'pending',
    progress: 0,
    note: '',
    attempts: 0,
    waitReason: null,
    pipelineId: null,
    checks: [],
  };
}

export function matrixRows(run: WorkflowRun): WorkflowMatrixRow[] {
  const rows: WorkflowMatrixRow[] = [];
  for (const chapter of run.chapters) {
    const cells: WorkflowCell[] = [];
    for (const step of run.steps) {
      cells.push(cellOf(run, chapter.id, step));
    }
    rows.push({ chapter, cells });
  }
  return rows;
}

export function stageSpans(steps: WorkflowStepId[]): WorkflowStageSpan[] {
  const spans: WorkflowStageSpan[] = [];
  for (const step of steps) {
    const stage = WORKFLOW_STEPS[step].stage;
    const last = spans[spans.length - 1];
    if (last && last.stage.id === stage) {
      last.span += 1;
    } else {
      spans.push({ stage: stageDef(stage), span: 1 });
    }
  }
  return spans;
}

export function runProgress(run: WorkflowRun): WorkflowProgress {
  let done = 0;
  let total = 0;
  for (const row of matrixRows(run)) {
    for (const cell of row.cells) {
      if (cell.state !== 'skipped') {
        total += 1;
        done += cell.state === 'done' ? 1 : 0;
      }
    }
  }
  return { done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0 };
}

export function runningCell(run: WorkflowRun): WorkflowCell | null {
  for (const cell of run.cells) {
    if (cell.state === 'running') {
      return cell;
    }
  }
  return null;
}

export function chapterOf(run: WorkflowRun, chapterId: string): WorkflowChapter | null {
  for (const chapter of run.chapters) {
    if (chapter.id === chapterId) {
      return chapter;
    }
  }
  return null;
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
