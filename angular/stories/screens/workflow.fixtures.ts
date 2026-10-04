import { ChapterRow } from '@services/models/novel.models';
import { WorkflowCell, WorkflowCellState, WorkflowChapter } from '@services/models/workflow.models';
import { WorkflowCheck, WorkflowDeliverable } from '@services/models/workflow.models';
import { WorkflowLogEntry } from '@services/models/workflow.models';
import { WorkflowMode, WorkflowOrder, WorkflowWaitReason } from '@services/models/workflow.models';
import { WorkflowReview, WorkflowRun, WorkflowRunStatus } from '@services/models/workflow.models';
import { WorkflowStepId } from '@services/models/workflow.models';

import { check, codeOnlyChecks, issue, passedChecks } from './workflow.checks';

export const WORKFLOW_NOVEL_ID = 1;

const FULL_STEPS: WorkflowStepId[] = [
  'script',
  'voices',
  'audio',
  'lookbook',
  'beats',
  'images',
  'timeline',
];

const AUDIO_STEPS: WorkflowStepId[] = ['script', 'voices', 'audio'];

const DEFAULT_GATES: WorkflowStepId[] = ['script', 'lookbook', 'images'];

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

const STATE_CODES: Record<string, WorkflowCellState> = {
  D: 'done',
  R: 'running',
  V: 'review',
  F: 'failed',
  Y: 'verifying',
  Q: 'queued',
  P: 'queued',
  S: 'skipped',
};

const PIPELINE_STEPS: WorkflowStepId[] = ['audio', 'lookbook', 'images', 'timeline'];

const DELIVERABLE_SUMMARIES: Record<WorkflowStepId, string> = {
  script: '{lines} lines · 6 speakers',
  voices: '6/6 speakers voiced',
  audio: '{minutes}:{seconds} · {lines} segments',
  lookbook: '2 characters, 1 place refreshed',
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
    out.push({ id: chapterId(seq), seq, title: CHAPTER_TITLES[seq - 1], priority: 0 });
  }
  return out;
}

export function workflowChaptersOf(ids: string[]): WorkflowChapter[] {
  const out: WorkflowChapter[] = [];
  for (const row of workflowChapterRows()) {
    if (ids.includes(row.id)) {
      out.push({ id: row.id, seq: row.seq, title: row.title, priority: 0 });
    }
  }
  return out;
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
  order: WorkflowOrder;
  status: WorkflowRunStatus;
  fromSeq: number;
  steps: WorkflowStepId[];
  gates: WorkflowStepId[];
  day: number;
  grid: string[];
  progress: Record<string, number>;
  notes: Record<string, string>;
  attempts: Record<string, number>;
  checks: Record<string, WorkflowCheck[]>;
  reviews: Omit<WorkflowReview, 'createdAt'>[];
  activity: Omit<WorkflowLogEntry, 'time'>[];
}

function cellKey(seq: number, step: WorkflowStepId): string {
  return `${seq}:${step}`;
}

function seedCells(seed: RunSeed): WorkflowCell[] {
  const cells: WorkflowCell[] = [];
  seed.grid.forEach(appendRowCells.bind(null, seed, cells));
  return cells;
}

function appendRowCells(seed: RunSeed, cells: WorkflowCell[], row: string, index: number): void {
  const seq = seed.fromSeq + index;
  for (let column = 0; column < seed.steps.length; column++) {
    const step = seed.steps[column];
    const key = cellKey(seq, step);
    const state = STATE_CODES[row[column]];
    cells.push({
      chapterId: chapterId(seq),
      step,
      state,
      progress: seed.progress[key] ?? 0,
      note: seed.notes[key] ?? '',
      attempts: seed.attempts[key] ?? (state === 'queued' ? 0 : 1),
      waitReason: state === 'queued' ? waitReasonOf(seed, index, column) : null,
      pipelineId: pipelineIdOf(seed, state, step, cells.length),
      checks: seed.checks[key] ?? checksOf(state, step, seq),
    });
  }
}

function checksOf(state: WorkflowCellState, step: WorkflowStepId, seq: number): WorkflowCheck[] {
  if (state === 'done') {
    return passedChecks(step, seq);
  }
  return state === 'verifying' ? codeOnlyChecks() : [];
}

function pipelineIdOf(
  seed: RunSeed,
  state: WorkflowCellState,
  step: WorkflowStepId,
  index: number,
): number | null {
  const started = state !== 'queued' && state !== 'skipped';
  return started && PIPELINE_STEPS.includes(step) ? seed.id * 100 + index : null;
}

function isSettled(code: string): boolean {
  return code === 'D' || code === 'S';
}

function waitReasonOf(seed: RunSeed, rowIndex: number, column: number): WorkflowWaitReason {
  const row = seed.grid[rowIndex];
  const previous = column > 0 ? row[column - 1] : 'D';
  if (previous === 'V') {
    return 'checkpoint';
  }
  if (
    seed.order === 'chapter' &&
    !seed.grid.slice(0, rowIndex).join('').split('').every(isSettled)
  ) {
    return 'chapter';
  }
  if (
    seed.order === 'step' &&
    column > 0 &&
    !seed.grid.every(isColumnSettled.bind(null, column - 1))
  ) {
    return 'step';
  }
  return isSettled(previous) ? 'lane' : 'previous';
}

function isColumnSettled(column: number, row: string): boolean {
  return isSettled(row[column]);
}

function seedDeliverables(seed: RunSeed, cells: WorkflowCell[]): WorkflowDeliverable[] {
  const out: WorkflowDeliverable[] = [];
  for (const cell of cells) {
    if (cell.state === 'done') {
      const seq = Number(cell.chapterId.slice(3));
      out.push({
        id: seed.id * 1000 + out.length + 1,
        chapterId: cell.chapterId,
        step: cell.step,
        summary: deliverableSummary(cell.step, seq),
        savedAt: stamp(seed.day, (seq - seed.fromSeq) * 40 + seed.steps.indexOf(cell.step) * 5),
      });
    }
  }
  return out;
}

function runOf(seed: RunSeed): WorkflowRun {
  const cells = seedCells(seed);
  const deliverables = seedDeliverables(seed, cells);
  const last = stamp(seed.day, seed.grid.length * 40);
  return {
    id: seed.id,
    projectId: seed.projectId,
    template: 'audiobook',
    mode: seed.mode,
    order: seed.order,
    maxAttempts: 2,
    status: seed.status,
    beatSeconds: 8,
    narration: 'cast',
    heading: true,
    pause: true,
    chapters: workflowChapters(seed.fromSeq, seed.fromSeq + seed.grid.length - 1),
    steps: seed.steps,
    gates: seed.gates,
    cells,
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

const SCRIPT_REVIEW_CHECKS: WorkflowCheck[] = [
  check('code', true),
  check('llm', false, 0.64, [
    issue(
      'block:B37',
      'Dialogue is attributed to Narrator; the source has Old Mother Ly speaking.',
    ),
    issue('block:B52', 'Paragraph 14 of the source (the ledger burning) is missing.'),
  ]),
];

const IMAGES_REVIEW_CHECKS: WorkflowCheck[] = [
  check('code', true),
  check('vision', false, 0.71, [
    issue('beat:7', 'Mai has an extra hand on the railing.'),
    issue('beat:15', 'Mai is missing her yellow raincoat (lookbook: mai_front.png).'),
  ]),
];

const BEATS_RETRY_CHECKS: WorkflowCheck[] = [check('code', true), check('llm', true, 0.86)];

const SEEDS: RunSeed[] = [
  {
    id: 101,
    projectId: 1,
    mode: 'checkpoint',
    order: 'pipelined',
    status: 'review',
    fromSeq: 1,
    steps: FULL_STEPS,
    gates: DEFAULT_GATES,
    day: 9,
    grid: ['DDDDDDD', 'DDDDDVP', 'DDDDDRP', 'VPPPPPP', 'YPPPPPP', 'PPPPPPP'],
    progress: { '3:images': 64, '5:script': 100 },
    notes: {
      '3:images': '20 of 31 illustrations rendered',
      '3:beats': 'Passed on attempt 2 after splitting beat 12 (14.2s)',
    },
    attempts: { '2:images': 3, '3:beats': 2, '4:script': 3 },
    checks: {
      '2:images': IMAGES_REVIEW_CHECKS,
      '3:beats': BEATS_RETRY_CHECKS,
      '4:script': SCRIPT_REVIEW_CHECKS,
    },
    reviews: [
      {
        id: 1,
        chapterId: chapterId(4),
        step: 'script',
        summary:
          'Verification still failed after 3 attempts. 151 lines drafted with two new speakers (Old Mother Ly, The Quay Clerk).',
        checks: SCRIPT_REVIEW_CHECKS,
      },
      {
        id: 2,
        chapterId: chapterId(2),
        step: 'images',
        summary: '29 of 31 illustrations passed vision QA; 2 still need a fix after 3 attempts.',
        checks: IMAGES_REVIEW_CHECKS,
      },
    ],
    activity: [
      {
        level: 'info',
        step: null,
        chapterId: null,
        text: 'Workflow started for chapters 1–6 (pipelined).',
      },
      { level: 'check', step: 'script', chapterId: chapterId(1), text: 'code ✓ · llm ✓ 0.91' },
      { level: 'ok', step: 'script', chapterId: chapterId(1), text: 'Script approved and saved.' },
      {
        level: 'ok',
        step: 'audio',
        chapterId: chapterId(1),
        text: '138 segments generated (18:24).',
      },
      { level: 'ok', step: 'timeline', chapterId: chapterId(1), text: 'Encoder timeline saved.' },
      {
        level: 'check',
        step: 'images',
        chapterId: chapterId(2),
        text: 'code ✓ · vision ✗ 0.71 — beat 7 extra hand; beat 15 raincoat missing (attempt 3/3)',
      },
      {
        level: 'warn',
        step: 'images',
        chapterId: chapterId(2),
        text: 'Retries exhausted; sent to review.',
      },
      {
        level: 'check',
        step: 'beats',
        chapterId: chapterId(3),
        text: 'code ✗ — beat 12 is 14.2s (max 12s); retrying with feedback (attempt 1/3)',
      },
      {
        level: 'check',
        step: 'beats',
        chapterId: chapterId(3),
        text: 'code ✓ · llm ✓ 0.86 (attempt 2/3)',
      },
      {
        level: 'check',
        step: 'script',
        chapterId: chapterId(4),
        text: 'code ✓ · llm ✗ 0.64 — B37 wrong speaker; paragraph 14 missing (attempt 3/3)',
      },
      {
        level: 'warn',
        step: 'script',
        chapterId: chapterId(4),
        text: 'Retries exhausted; sent to review.',
      },
      {
        level: 'info',
        step: 'script',
        chapterId: chapterId(5),
        text: 'Draft ready; reviewer agent is checking it against the source.',
      },
      {
        level: 'info',
        step: 'images',
        chapterId: chapterId(3),
        text: 'Rendering illustrations with 3 lookbook references per beat.',
      },
    ],
  },
  {
    id: 102,
    projectId: 5,
    mode: 'auto',
    order: 'chapter',
    status: 'running',
    fromSeq: 1,
    steps: FULL_STEPS,
    gates: [],
    day: 9,
    grid: ['DDRPPPP', 'PPPPPPP', 'PPPPPPP'],
    progress: { '1:audio': 38 },
    notes: {},
    attempts: {},
    checks: {},
    reviews: [],
    activity: [
      {
        level: 'info',
        step: null,
        chapterId: null,
        text: 'Workflow started for chapters 1–3 (by chapter).',
      },
      { level: 'check', step: 'voices', chapterId: chapterId(1), text: 'code ✓' },
      {
        level: 'ok',
        step: 'voices',
        chapterId: chapterId(1),
        text: 'All 4 speakers already voiced.',
      },
      { level: 'info', step: 'audio', chapterId: chapterId(1), text: 'Generating 64 segments.' },
    ],
  },
  {
    id: 103,
    projectId: 1,
    mode: 'checkpoint',
    order: 'step',
    status: 'failed',
    fromSeq: 7,
    steps: AUDIO_STEPS,
    gates: ['script'],
    day: 8,
    grid: ['DDD', 'DDF'],
    progress: {},
    notes: { '8:audio': 'Cloud voice quota exceeded after 41 of 157 segments' },
    attempts: {},
    checks: {},
    reviews: [],
    activity: [
      {
        level: 'info',
        step: null,
        chapterId: null,
        text: 'Workflow started for chapters 7–8 (by step).',
      },
      { level: 'ok', step: 'audio', chapterId: chapterId(7), text: '149 segments generated.' },
      {
        level: 'err',
        step: 'audio',
        chapterId: chapterId(8),
        text: 'Cloud voice quota exceeded after 41 of 157 segments. Saved segments are kept.',
      },
    ],
  },
  {
    id: 104,
    projectId: 1,
    mode: 'auto',
    order: 'pipelined',
    status: 'completed',
    fromSeq: 11,
    steps: FULL_STEPS,
    gates: [],
    day: 6,
    grid: ['DDDDDDD', 'DDDDDDD'],
    progress: {},
    notes: {},
    attempts: {},
    checks: {},
    reviews: [],
    activity: [
      { level: 'info', step: null, chapterId: null, text: 'Workflow started for chapters 11–12.' },
      { level: 'ok', step: null, chapterId: null, text: 'All 14 deliverables saved.' },
    ],
  },
];

export function workflowRunFixtures(): WorkflowRun[] {
  return SEEDS.map(runOf);
}
