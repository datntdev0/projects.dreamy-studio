import { ChapterRow } from '@services/models/novel.models';
import {
  WorkflowChapter,
  WorkflowCheck,
  WorkflowDeliverable,
} from '@services/models/workflow.models';
import { WorkflowLogEntry, WorkflowMode, WorkflowReview } from '@services/models/workflow.models';
import { WorkflowRun, WorkflowRunStatus, WorkflowStepId } from '@services/models/workflow.models';
import { WorkflowTask, WorkflowTaskState } from '@services/models/workflow.models';

import { check, codeOnlyChecks, issue, passedChecks } from './workflow.checks';

export interface TaskPlan {
  id: string;
  label: string;
  chapterIds: string[];
  entryId: string | null;
}

interface LookbookSeedEntry {
  id: string;
  name: string;
  chapters: number[];
}

export const WORKFLOW_NOVEL_ID = 1;

const FULL_STEPS: WorkflowStepId[] = [
  'script',
  'voices',
  'audio',
  'lookbookDescription',
  'lookbookVisual',
  'beats',
  'images',
  'timeline',
];

const AUDIO_STEPS: WorkflowStepId[] = ['script', 'voices', 'audio'];

const DEFAULT_GATES: WorkflowStepId[] = [
  'script',
  'lookbookDescription',
  'lookbookVisual',
  'images',
];

const CHAPTER_TITLES = [
  'The Last Lamp',
  'A Clerk from the Quay',
  'What the Tide Returned',
  'The Ledger of Names',
  'Salt and Glass',
  "The Bell That Wasn't Rung",
  'Nine Windows, One Shutter',
  "The Salt Merchant's Debt",
  'A Light Under the Water',
  'The Council Counts Back',
  'Low Tide Arithmetic',
  "The Keeper's Answer",
  'Fog over Harrowmere',
  'The Lamplighter’s Apprentice',
  'Letters in Brine',
  'A Door in the Seawall',
  'Second Tide',
  'The Glass Choir',
  'What Mai Kept',
  'Dead Reckoning',
  'The Drowned Bell Tower',
  'Ink and Ballast',
  'The Last Ferry',
  'Harrowmere Lit Again',
];

const STATE_CODES: Record<string, WorkflowTaskState> = {
  D: 'done',
  R: 'running',
  V: 'review',
  F: 'failed',
  Y: 'verifying',
  Q: 'queued',
  S: 'skipped',
};

const PIPELINE_STEPS: WorkflowStepId[] = ['audio', 'lookbookVisual', 'images', 'timeline'];

const DESCRIPTION_BATCH = 5;

const LOOKBOOK_ENTRIES: LookbookSeedEntry[] = [
  { id: 'e-mai', name: 'Mai Quill', chapters: [1, 2, 3, 4, 5, 6, 12] },
  { id: 'e-harrowmere', name: 'Harrowmere', chapters: [1, 2, 4, 6, 11, 12] },
  { id: 'e-lantern', name: 'The Brass Lantern', chapters: [1, 3, 5, 11] },
  { id: 'e-keeper', name: 'The Keeper', chapters: [2, 5, 6, 8, 12] },
  { id: 'e-ledger', name: 'The Ledger', chapters: [4, 7, 8] },
];

const DELIVERABLE_SUMMARIES: Record<WorkflowStepId, string> = {
  script: '{lines} lines · 6 speakers',
  voices: '6/6 speakers voiced',
  audio: '{minutes}:{seconds} · {lines} segments',
  lookbookDescription: '2 characters, 1 place described',
  lookbookVisual: '1 reference image rendered',
  beats: '{beats} beats · avg 6.4s',
  images: '{beats} illustrations · 16:9',
  timeline: 'Encoder timeline updated · {minutes}:{seconds}',
};

function stamp(day: number, minutes: number): string {
  const hour = String(8 + Math.floor(minutes / 60)).padStart(2, '0');
  const minute = String(minutes % 60).padStart(2, '0');
  return `2026-12-${String(day).padStart(2, '0')}T${hour}:${minute}:00Z`;
}

function chapterId(seq: number): string {
  return `ch-${String(seq).padStart(2, '0')}`;
}

function wordsOf(seq: number): number {
  return 2300 + ((seq * 337) % 1200);
}

export function workflowChapterRows(): ChapterRow[] {
  const rows: ChapterRow[] = [];
  for (let index = 0; index < CHAPTER_TITLES.length; index++) {
    rows.push({
      id: chapterId(index + 1),
      novelId: WORKFLOW_NOVEL_ID,
      seq: index + 1,
      title: CHAPTER_TITLES[index],
      wordCount: wordsOf(index + 1),
      createdAt: stamp(1, 0),
      updatedAt: stamp(1, 0),
    });
  }
  return rows;
}

export function workflowChapters(fromSeq: number, toSeq: number): WorkflowChapter[] {
  const out: WorkflowChapter[] = [];
  for (let seq = fromSeq; seq <= toSeq; seq++) {
    out.push({ id: chapterId(seq), seq, title: CHAPTER_TITLES[seq - 1] });
  }
  return out;
}

export function workflowChaptersOf(ids: string[]): WorkflowChapter[] {
  const out: WorkflowChapter[] = [];
  for (const row of workflowChapterRows()) {
    if (ids.includes(row.id)) {
      out.push({ id: row.id, seq: row.seq, title: row.title });
    }
  }
  return out;
}

function workflowTaskLabel(chapter: WorkflowChapter): string {
  return `Ch. ${chapter.seq} — ${chapter.title}`;
}

function chapterPlan(chapter: WorkflowChapter): TaskPlan {
  return {
    id: chapter.id,
    label: workflowTaskLabel(chapter),
    chapterIds: [chapter.id],
    entryId: null,
  };
}

function batchPlan(batch: WorkflowChapter[]): TaskPlan {
  const first = batch[0];
  const last = batch[batch.length - 1];
  return {
    id: first.id,
    label: `Ch.${first.seq}–${last.seq}`,
    chapterIds: batch.map(chapterIdOf),
    entryId: null,
  };
}

function chapterIdOf(chapter: WorkflowChapter): string {
  return chapter.id;
}

function descriptionPlans(chapters: WorkflowChapter[]): TaskPlan[] {
  const plans: TaskPlan[] = [];
  for (let start = 0; start < chapters.length; start += DESCRIPTION_BATCH) {
    plans.push(batchPlan(chapters.slice(start, start + DESCRIPTION_BATCH)));
  }
  return plans;
}

function entryPlan(chapters: WorkflowChapter[], entry: LookbookSeedEntry): TaskPlan | null {
  const appearing = chapters.filter(appearsIn.bind(null, entry));
  if (appearing.length === 0) {
    return null;
  }
  return {
    id: entry.id,
    label: entry.name,
    chapterIds: appearing.map(chapterIdOf),
    entryId: entry.id,
  };
}

function appearsIn(entry: LookbookSeedEntry, chapter: WorkflowChapter): boolean {
  return entry.chapters.includes(chapter.seq);
}

function isPlan(plan: TaskPlan | null): plan is TaskPlan {
  return plan !== null;
}

function visualPlans(chapters: WorkflowChapter[]): TaskPlan[] {
  return LOOKBOOK_ENTRIES.map(entryPlan.bind(null, chapters)).filter(isPlan);
}

export function taskPlans(step: WorkflowStepId, chapters: WorkflowChapter[]): TaskPlan[] {
  if (step === 'lookbookDescription') {
    return descriptionPlans(chapters);
  }
  return step === 'lookbookVisual' ? visualPlans(chapters) : chapters.map(chapterPlan);
}

export function seqOfTask(task: WorkflowTask): number {
  return Number(task.scope.chapterIds[0].slice(3));
}

function planTask(step: WorkflowStepId, state: WorkflowTaskState, plan: TaskPlan): WorkflowTask {
  return {
    id: plan.id,
    step,
    scope: { chapterIds: plan.chapterIds, entryId: plan.entryId },
    label: plan.label,
    state,
    progress: 0,
    note: '',
    attempts: state === 'queued' ? 0 : 1,
    waitReason: state === 'queued' ? 'lane' : null,
    pipelineId: null,
    checks: [],
  };
}

export function queuedTasks(step: WorkflowStepId, chapters: WorkflowChapter[]): WorkflowTask[] {
  return taskPlans(step, chapters).map(planTask.bind(null, step, 'queued'));
}

export function deliverableSummary(step: WorkflowStepId, seq: number): string {
  const lines = 120 + ((seq * 23) % 60);
  const seconds = lines * 8;
  return DELIVERABLE_SUMMARIES[step]
    .replace('{lines}', String(lines))
    .replace('{beats}', String(Math.round(lines / 5)))
    .replace('{minutes}', String(Math.floor(seconds / 60)))
    .replace('{seconds}', String(seconds % 60).padStart(2, '0'));
}

interface RunSeed {
  id: number;
  projectId: number;
  mode: WorkflowMode;
  overwrite: boolean;
  status: WorkflowRunStatus;
  fromSeq: number;
  chapterCount: number;
  steps: WorkflowStepId[];
  gates: WorkflowStepId[];
  day: number;
  plan: Partial<Record<WorkflowStepId, string>>;
  progress: Record<string, number>;
  notes: Record<string, string>;
  attempts: Record<string, number>;
  checks: Record<string, WorkflowCheck[]>;
  reviews: Omit<WorkflowReview, 'createdAt'>[];
  activity: Omit<WorkflowLogEntry, 'time'>[];
}

function taskKey(taskId: string, step: WorkflowStepId): string {
  return `${taskId}:${step}`;
}

function plannedSteps(seed: RunSeed): WorkflowStepId[] {
  return seed.steps.filter(isPlanned.bind(null, seed));
}

function isPlanned(seed: RunSeed, step: WorkflowStepId): boolean {
  return seed.plan[step] !== undefined;
}

function seedTasks(seed: RunSeed): WorkflowTask[] {
  const chapters = workflowChapters(seed.fromSeq, seed.fromSeq + seed.chapterCount - 1);
  const tasks: WorkflowTask[] = [];
  for (const step of plannedSteps(seed)) {
    const codes = seed.plan[step] ?? '';
    const plans = taskPlans(step, chapters);
    for (let index = 0; index < plans.length; index++) {
      tasks.push(seedTask(seed, step, plans[index], codes[index] ?? 'D', tasks.length));
    }
  }
  return tasks;
}

function seedTask(
  seed: RunSeed,
  step: WorkflowStepId,
  plan: TaskPlan,
  code: string,
  index: number,
): WorkflowTask {
  const key = taskKey(plan.id, step);
  const state = STATE_CODES[code];
  const task = planTask(step, state, plan);
  return {
    ...task,
    progress: seed.progress[key] ?? 0,
    note: seed.notes[key] ?? '',
    attempts: seed.attempts[key] ?? task.attempts,
    pipelineId: pipelineIdOf(seed, state, step, index),
    checks: seed.checks[key] ?? checksOf(state, step, seqOfTask(task)),
  };
}

function checksOf(state: WorkflowTaskState, step: WorkflowStepId, seq: number): WorkflowCheck[] {
  if (state === 'done') {
    return passedChecks(step, seq);
  }
  return state === 'verifying' ? codeOnlyChecks() : [];
}

function pipelineIdOf(
  seed: RunSeed,
  state: WorkflowTaskState,
  step: WorkflowStepId,
  index: number,
): number | null {
  const started = state !== 'queued' && state !== 'skipped';
  return started && PIPELINE_STEPS.includes(step) ? seed.id * 100 + index : null;
}

function seedDeliverables(seed: RunSeed, tasks: WorkflowTask[]): WorkflowDeliverable[] {
  const out: WorkflowDeliverable[] = [];
  for (const task of tasks) {
    if (task.state === 'done') {
      const seq = seqOfTask(task);
      out.push({
        id: seed.id * 1000 + out.length + 1,
        taskId: task.id,
        step: task.step,
        summary: deliverableSummary(task.step, seq),
        savedAt: stamp(seed.day, (seq - seed.fromSeq) * 8 + seed.steps.indexOf(task.step) * 5),
      });
    }
  }
  return out;
}

function runOf(seed: RunSeed): WorkflowRun {
  const tasks = seedTasks(seed);
  const deliverables = seedDeliverables(seed, tasks);
  const last = stamp(seed.day, seed.chapterCount * 40);
  return {
    id: seed.id,
    projectId: seed.projectId,
    template: 'audiobook',
    mode: seed.mode,
    overwrite: seed.overwrite,
    maxAttempts: 2,
    status: seed.status,
    beatSeconds: 8,
    narration: 'cast',
    heading: true,
    pause: true,
    lookbookKinds: ['character', 'location', 'artifact'],
    chapters: workflowChapters(seed.fromSeq, seed.fromSeq + seed.chapterCount - 1),
    steps: seed.steps,
    gates: seed.gates,
    planned: plannedSteps(seed),
    tasks,
    deliverables,
    reviews: seed.reviews.map(withCreatedAt.bind(null, last)),
    activity: seed.activity.map(withTime.bind(null, seed.day)),
    createdAt: stamp(seed.day, 0),
    updatedAt: last,
  };
}

function withCreatedAt(
  createdAt: string,
  review: Omit<WorkflowReview, 'createdAt'>,
): WorkflowReview {
  return { ...review, createdAt };
}

function withTime(
  day: number,
  entry: Omit<WorkflowLogEntry, 'time'>,
  index: number,
): WorkflowLogEntry {
  return { ...entry, time: stamp(day, index * 9) };
}

const IMAGES_REVIEW_CHECKS: WorkflowCheck[] = [
  check('code', true),
  check('vision', false, 0.71, [
    issue('beat:7', 'Mai has an extra hand on the railing.'),
    issue('beat:15', 'Mai is missing her yellow raincoat (lookbook: mai_front.png).'),
  ]),
];

const IMAGES_SECOND_REVIEW_CHECKS: WorkflowCheck[] = [
  check('code', true),
  check('vision', false, 0.68, [
    issue('beat:4', 'The lamp is lit although the scene happens at noon.'),
  ]),
];

const BEATS_RETRY_CHECKS: WorkflowCheck[] = [check('code', true), check('llm', true, 0.86)];

const SEEDS: RunSeed[] = [
  {
    id: 101,
    projectId: 1,
    mode: 'checkpoint',
    overwrite: false,
    status: 'review',
    fromSeq: 1,
    chapterCount: 6,
    steps: FULL_STEPS,
    gates: DEFAULT_GATES,
    day: 9,
    plan: {
      script: 'DDDDDD',
      voices: 'DDDDDD',
      audio: 'DDDDDD',
      lookbookDescription: 'DD',
      lookbookVisual: 'DDDDD',
      beats: 'DDDDDD',
      images: 'DVVRYQ',
    },
    progress: { 'ch-04:images': 64 },
    notes: {
      'ch-04:images': '20 of 31 illustrations rendered',
      'ch-03:beats': 'Passed on attempt 2 after splitting beat 12 (14.2s)',
    },
    attempts: { 'ch-02:images': 3, 'ch-03:images': 3, 'ch-03:beats': 2 },
    checks: {
      'ch-02:images': IMAGES_REVIEW_CHECKS,
      'ch-03:images': IMAGES_SECOND_REVIEW_CHECKS,
      'ch-03:beats': BEATS_RETRY_CHECKS,
    },
    reviews: [
      {
        id: 1,
        taskId: chapterId(2),
        step: 'images',
        summary: '29 of 31 illustrations passed vision QA; 2 still need a fix after 3 attempts.',
        checks: IMAGES_REVIEW_CHECKS,
      },
      {
        id: 2,
        taskId: chapterId(3),
        step: 'images',
        summary: '24 of 25 illustrations passed vision QA; 1 still needs a fix after 3 attempts.',
        checks: IMAGES_SECOND_REVIEW_CHECKS,
      },
    ],
    activity: [
      {
        level: 'info',
        step: null,
        taskId: null,
        text: 'Workflow started for chapters 1–6.',
      },
      { level: 'check', step: 'script', taskId: chapterId(1), text: 'code ✓ · llm ✓ 0.91' },
      { level: 'ok', step: 'script', taskId: chapterId(1), text: 'Script approved and saved.' },
      {
        level: 'ok',
        step: 'audio',
        taskId: chapterId(1),
        text: '138 segments generated (18:24).',
      },
      {
        level: 'check',
        step: 'beats',
        taskId: chapterId(3),
        text: 'code ✗ — beat 12 is 14.2s (max 12s); retrying with feedback (attempt 1/3)',
      },
      {
        level: 'check',
        step: 'beats',
        taskId: chapterId(3),
        text: 'code ✓ · llm ✓ 0.86 (attempt 2/3)',
      },
      {
        level: 'info',
        step: 'lookbookDescription',
        taskId: null,
        text: 'Step lookbookDescription planned: 2 tasks (Ch.1–5, Ch.6).',
      },
      {
        level: 'info',
        step: 'lookbookVisual',
        taskId: null,
        text: 'Step lookbookVisual planned: 5 tasks, one per entry.',
      },
      { level: 'info', step: 'images', taskId: null, text: 'Step images planned: 6 tasks.' },
      {
        level: 'check',
        step: 'images',
        taskId: chapterId(2),
        text: 'code ✓ · vision ✗ 0.71 — beat 7 extra hand; beat 15 raincoat missing (attempt 3/3)',
      },
      {
        level: 'warn',
        step: 'images',
        taskId: chapterId(2),
        text: 'Retries exhausted; sent to review.',
      },
      {
        level: 'info',
        step: 'images',
        taskId: chapterId(4),
        text: 'Rendering illustrations with 3 lookbook references per beat.',
      },
    ],
  },
  {
    id: 102,
    projectId: 5,
    mode: 'auto',
    overwrite: false,
    status: 'running',
    fromSeq: 1,
    chapterCount: 3,
    steps: FULL_STEPS,
    gates: [],
    day: 9,
    plan: { script: 'DDD', voices: 'DDD', audio: 'DRQ' },
    progress: { 'ch-02:audio': 38 },
    notes: {},
    attempts: {},
    checks: {},
    reviews: [],
    activity: [
      {
        level: 'info',
        step: null,
        taskId: null,
        text: 'Workflow started for chapters 1–3.',
      },
      { level: 'check', step: 'voices', taskId: chapterId(1), text: 'code ✓' },
      {
        level: 'ok',
        step: 'voices',
        taskId: chapterId(1),
        text: 'All 4 speakers already voiced.',
      },
      { level: 'info', step: 'audio', taskId: chapterId(2), text: 'Generating 64 segments.' },
    ],
  },
  {
    id: 103,
    projectId: 1,
    mode: 'checkpoint',
    overwrite: true,
    status: 'failed',
    fromSeq: 7,
    chapterCount: 2,
    steps: AUDIO_STEPS,
    gates: ['script'],
    day: 8,
    plan: { script: 'DD', voices: 'DD', audio: 'DF' },
    progress: {},
    notes: { 'ch-08:audio': 'Cloud voice quota exceeded after 41 of 157 segments' },
    attempts: {},
    checks: {},
    reviews: [],
    activity: [
      {
        level: 'info',
        step: null,
        taskId: null,
        text: 'Workflow started for chapters 7–8.',
      },
      { level: 'ok', step: 'audio', taskId: chapterId(7), text: '149 segments generated.' },
      {
        level: 'err',
        step: 'audio',
        taskId: chapterId(8),
        text: 'Cloud voice quota exceeded after 41 of 157 segments. Saved segments are kept.',
      },
    ],
  },
  {
    id: 104,
    projectId: 1,
    mode: 'auto',
    overwrite: false,
    status: 'completed',
    fromSeq: 11,
    chapterCount: 2,
    steps: FULL_STEPS,
    gates: [],
    day: 6,
    plan: {
      script: 'DD',
      voices: 'DD',
      audio: 'DD',
      lookbookDescription: 'D',
      lookbookVisual: 'DDSD',
      beats: 'DD',
      images: 'DD',
      timeline: 'DD',
    },
    progress: {},
    notes: { 'e-lantern:lookbookVisual': 'Skipped: no new characters or places in this chapter' },
    attempts: {},
    checks: {},
    reviews: [],
    activity: [
      { level: 'info', step: null, taskId: null, text: 'Workflow started for chapters 11–12.' },
      { level: 'ok', step: null, taskId: null, text: 'All 17 tasks saved.' },
    ],
  },
];

export function workflowRunFixtures(): WorkflowRun[] {
  return SEEDS.map(runOf);
}
