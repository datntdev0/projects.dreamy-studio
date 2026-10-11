import { PipelineSnapshot, PipelineStatus, PipelineTask } from '@services/models/pipeline.models';
import { PipelineCheck, PipelineSubtask, TaskStatus } from '@services/models/pipeline.models';
import { PipelineRunPhase } from '@services/models/pipeline.models';

export const NOVEL_NAMES: Record<number, string> = {
  1: 'Người giữ đèn Harrowmere',
  2: 'Gió qua thung lũng',
};

export const PROJECT_NAMES: Record<number, string> = {
  1: 'Harrowmere audiobook',
};

interface SubtaskSpec {
  status: TaskStatus;
  phase?: PipelineRunPhase;
  attempts?: number;
  issues?: string[];
  error?: string;
}

interface TaskSpec {
  chapter: number;
  status: TaskStatus;
  phase?: PipelineRunPhase;
  passage?: number;
  progress?: number;
  error?: string;
  noun?: string;
  label?: string;
  stages?: TaskStatus[];
  subtasks?: (TaskStatus | SubtaskSpec)[];
}

interface PipelineSpec {
  id: number;
  novelId: number | null;
  projectId?: number;
  kind?: string;
  target: string;
  status: PipelineStatus;
  startedAt: string;
  finishedAt: string | null;
  tasks: TaskSpec[];
}

const EXPORT_STAGES = ['prepare', 'encode', 'finish'];
const EXPORT_NAME = 'Harrowmere tập 1';
const TASK_STEP_MS = 24000;
const SUBTASK_NOUN = 'Segment';
const SUBTASK_ERROR = 'TTS model is not loaded: vieneu-v2';
const REVIEW_SCORE = 0.41;
const TASK_SPAN_MS = 21000;
const MINUTE_MS = 60000;

function shifted(iso: string, ms: number): string {
  return new Date(new Date(iso).getTime() + ms).toISOString();
}

const SAMPLE_CHECKS: PipelineCheck[] = [
  { layer: 'code', pass: true, score: null, issues: [] },
  {
    layer: 'llm',
    pass: true,
    score: 0.82,
    issues: [
      {
        code: 'missing_speech_tag',
        message: 'Hai câu thoại đứng liền nhau mà không có thẻ người nói.',
        target: 'block:B30',
        label: '#30',
      },
      {
        code: 'altered_text',
        message: 'Bản script rút gọn câu thoại so với nguồn.',
        target: 'block:B3',
        label: '#3',
      },
    ],
  },
];

function reviewChecksOf(issues: string[]): PipelineCheck[] {
  return [
    { layer: 'code', pass: true, score: null, issues: [] },
    {
      layer: 'llm',
      pass: false,
      score: REVIEW_SCORE,
      issues: issues.map((message, at) => ({
        code: 'anatomy',
        message,
        target: null,
        label: `#${at + 1}`,
      })),
    },
  ];
}

function subtaskSpecOf(spec: TaskStatus | SubtaskSpec): SubtaskSpec {
  return typeof spec === 'string' ? { status: spec } : spec;
}

function subtaskOf(task: TaskSpec, item: TaskStatus | SubtaskSpec, index: number): PipelineSubtask {
  const spec = subtaskSpecOf(item);
  const noun = task.noun ?? SUBTASK_NOUN;
  const issues = spec.issues ?? [];
  return {
    id: `${noun.toLowerCase()}-${task.chapter}-${index + 1}`,
    label: `${noun} ${index + 1}`,
    status: spec.status,
    phase: spec.phase ?? null,
    error: spec.status === 'failed' ? (spec.error ?? SUBTASK_ERROR) : '',
    checks: issues.length > 0 ? reviewChecksOf(issues) : [],
    attempts: spec.attempts ?? (spec.status === 'queued' ? 0 : 1),
    startedAt: null,
    finishedAt: null,
  };
}

function subtaskIssuesOf(task: TaskSpec): string[] {
  return (task.subtasks ?? []).flatMap((item) => subtaskSpecOf(item).issues ?? []);
}

function taskChecksOf(spec: TaskSpec): PipelineCheck[] {
  const issues = subtaskIssuesOf(spec);
  if (issues.length > 0) {
    return reviewChecksOf(issues);
  }
  return spec.status === 'completed' ? SAMPLE_CHECKS : [];
}

function segments(done: number, running: number, queued: number): TaskStatus[] {
  return [
    ...Array<TaskStatus>(done).fill('completed'),
    ...Array<TaskStatus>(running).fill('running'),
    ...Array<TaskStatus>(queued).fill('queued'),
  ];
}

function stageOf(task: TaskSpec, status: TaskStatus, index: number): PipelineSubtask {
  return { ...subtaskOf(task, status, index), id: EXPORT_STAGES[index], label: '' };
}

function subtasksOf(spec: TaskSpec): PipelineSubtask[] {
  return spec.stages
    ? spec.stages.map((status, at) => stageOf(spec, status, at))
    : (spec.subtasks ?? []).map((item, at) => subtaskOf(spec, item, at));
}

function taskOf(spec: TaskSpec, index: number, base: string): PipelineTask {
  const startedAt = shifted(base, index * TASK_STEP_MS);
  const started = spec.status === 'queued' ? null : startedAt;
  const done =
    spec.status === 'completed' || spec.status === 'failed' || spec.status === 'cancelled';
  const finished = done ? shifted(startedAt, TASK_SPAN_MS) : null;
  const progress = spec.status === 'completed' ? 100 : (spec.progress ?? 0);
  return {
    id: index + 1,
    chapterId: `ch-${spec.chapter}`,
    passage: spec.passage ?? null,
    segmentId: null,
    label: spec.label ?? '',
    status: spec.status,
    phase: spec.phase ?? null,
    progress,
    error: spec.error ?? '',
    result: spec.status === 'completed' ? '33 blocks, 1528 words' : '',
    checks: taskChecksOf(spec),
    attempts: spec.status === 'completed' ? 1 : 0,
    session: '',
    startedAt: started,
    finishedAt: finished,
    subtasks: subtasksOf(spec),
  };
}

function count(tasks: PipelineTask[], status: TaskStatus): number {
  return tasks.filter((task) => task.status === status).length;
}

function pipelineOf(spec: PipelineSpec): PipelineSnapshot {
  const tasks = spec.tasks.map((task, index) => taskOf(task, index, spec.startedAt));
  return {
    id: spec.id,
    novelId: spec.novelId,
    projectId: spec.projectId ?? null,
    kind: spec.kind ?? 'translation',
    target: spec.target,
    status: spec.status,
    total: tasks.length,
    done: count(tasks, 'completed'),
    failed: count(tasks, 'failed'),
    createdAt: spec.startedAt,
    startedAt: spec.startedAt,
    finishedAt: spec.finishedAt,
    params: {},
    tasks,
  };
}

function chapters(from: number, to: number, status: TaskStatus): TaskSpec[] {
  const out: TaskSpec[] = [];
  for (let chapter = from; chapter <= to; chapter += 1) {
    out.push({ chapter, status });
  }
  return out;
}

function minutesAgo(minutes: number, seconds = 0): string {
  return new Date(Date.now() - minutes * MINUTE_MS - seconds * 1000).toISOString();
}

export function runningPipeline(novelId = 1): PipelineSnapshot {
  return pipelineOf({
    id: 5,
    novelId,
    target: 'VI',
    status: 'running',
    startedAt: minutesAgo(2, 14),
    finishedAt: null,
    tasks: [
      ...chapters(1, 2, 'completed'),
      { chapter: 3, status: 'running', phase: 'verifying', progress: 60 },
      { chapter: 4, status: 'running', phase: 'generating', progress: 20 },
      ...chapters(5, 12, 'queued'),
    ],
  });
}

export function runningAnalysis(novelId = 2): PipelineSnapshot {
  return pipelineOf({
    id: 6,
    novelId,
    kind: 'analysis',
    target: 'Knowledge',
    status: 'running',
    startedAt: minutesAgo(6, 40),
    finishedAt: null,
    tasks: [
      ...chapters(1, 8, 'completed'),
      { chapter: 9, status: 'running', progress: 75 },
      { chapter: 10, status: 'running', progress: 40 },
      ...chapters(11, 12, 'queued'),
    ],
  });
}

export function runningAudio(projectId = 1): PipelineSnapshot {
  return pipelineOf({
    id: 7,
    novelId: null,
    projectId,
    kind: 'audio',
    target: 'Voice An',
    status: 'running',
    startedAt: minutesAgo(1, 5),
    finishedAt: null,
    tasks: [
      { chapter: 1, status: 'completed', subtasks: segments(12, 0, 0) },
      { chapter: 2, status: 'completed', subtasks: segments(9, 0, 0) },
      { chapter: 3, status: 'running', progress: 35, subtasks: segments(5, 3, 6) },
      { chapter: 4, status: 'queued', subtasks: segments(0, 0, 10) },
      { chapter: 5, status: 'queued', subtasks: segments(0, 0, 8) },
    ],
  });
}

export function runningStoryboard(projectId = 1): PipelineSnapshot {
  return pipelineOf({
    id: 10,
    novelId: null,
    projectId,
    kind: 'storybookImages',
    target: 'Storyboard',
    status: 'running',
    startedAt: minutesAgo(3, 20),
    finishedAt: null,
    tasks: [
      {
        chapter: 1,
        status: 'completed',
        noun: 'Beat',
        subtasks: [
          ...segments(6, 0, 0),
          {
            status: 'completed',
            attempts: 3,
            issues: ['The left hand has six fingers.', 'The lamp post merges into the roof line.'],
          },
          { status: 'completed', attempts: 2 },
        ],
      },
      {
        chapter: 2,
        status: 'running',
        phase: 'generating',
        progress: 40,
        noun: 'Beat',
        subtasks: [
          ...segments(3, 0, 0),
          { status: 'running', phase: 'verifying', attempts: 2 },
          { status: 'running', phase: 'generating', attempts: 3 },
          ...segments(0, 0, 3),
        ],
      },
      { chapter: 3, status: 'queued', noun: 'Beat', subtasks: segments(0, 0, 6) },
    ],
  });
}

export function runningRender(novelId = 1): PipelineSnapshot {
  return pipelineOf({
    id: 8,
    novelId,
    kind: 'exporter',
    target: EXPORT_NAME,
    status: 'running',
    startedAt: minutesAgo(12, 30),
    finishedAt: null,
    tasks: [
      {
        chapter: 1,
        label: EXPORT_NAME,
        status: 'running',
        progress: 82,
        stages: ['completed', 'running', 'queued'],
      },
    ],
  });
}

export function runningLarge(novelId = 2): PipelineSnapshot {
  return pipelineOf({
    id: 9,
    novelId,
    kind: 'analysis',
    target: 'Knowledge',
    status: 'running',
    startedAt: minutesAgo(41, 8),
    finishedAt: null,
    tasks: [
      ...chapters(1, 74, 'completed'),
      { chapter: 75, status: 'failed', error: 'Ontology parse error' },
      ...chapters(76, 96, 'completed'),
      { chapter: 97, status: 'running', progress: 55 },
      { chapter: 98, status: 'running', progress: 10 },
      ...chapters(99, 160, 'queued'),
    ],
  });
}

export function pipelineHistory(): PipelineSnapshot[] {
  return [
    pipelineOf({
      id: 4,
      novelId: 1,
      target: 'VI',
      status: 'failed',
      startedAt: '2026-11-16T14:05:00Z',
      finishedAt: '2026-11-16T14:09:12Z',
      tasks: [
        ...chapters(1, 2, 'completed'),
        { chapter: 3, status: 'failed', error: 'Provider timed out after 120s' },
        { chapter: 4, status: 'failed', passage: 2, error: 'Output was not valid JSON' },
        { chapter: 5, status: 'completed' },
      ],
    }),
    pipelineOf({
      id: 3,
      novelId: 2,
      target: 'EN',
      status: 'completed',
      startedAt: '2026-11-16T09:40:00Z',
      finishedAt: '2026-11-16T09:40:21Z',
      tasks: [{ chapter: 2, passage: 4, status: 'completed' }],
    }),
    pipelineOf({
      id: 2,
      novelId: 1,
      target: 'VI',
      status: 'cancelled',
      startedAt: '2026-11-15T20:12:00Z',
      finishedAt: '2026-11-15T20:14:48Z',
      tasks: [...chapters(1, 3, 'completed'), ...chapters(4, 8, 'cancelled')],
    }),
    pipelineOf({
      id: 1,
      novelId: 1,
      target: 'VI',
      status: 'completed',
      startedAt: '2026-11-15T10:00:00Z',
      finishedAt: '2026-11-15T10:06:05Z',
      tasks: chapters(1, 12, 'completed'),
    }),
  ];
}

export function mixedHistory(): PipelineSnapshot[] {
  return [
    pipelineOf({
      id: 15,
      novelId: null,
      projectId: 1,
      kind: 'lookbookVisual',
      target: 'Lookbook',
      status: 'completed',
      startedAt: '2026-11-17T09:10:00Z',
      finishedAt: '2026-11-17T09:16:30Z',
      tasks: [
        {
          chapter: 1,
          status: 'completed',
          noun: 'Variant',
          subtasks: [
            'completed',
            { status: 'completed', attempts: 2 },
            {
              status: 'completed',
              attempts: 3,
              issues: ['The coat collar is drawn on the wrong side of the neck.'],
            },
          ],
        },
        {
          chapter: 2,
          status: 'failed',
          error: 'Variant 2 failed after 3 attempts',
          noun: 'Variant',
          subtasks: [
            'completed',
            { status: 'failed', attempts: 3, error: 'Image provider returned an empty result' },
          ],
        },
      ],
    }),
    pipelineOf({
      id: 14,
      novelId: 1,
      kind: 'audio',
      target: 'Voice An',
      status: 'failed',
      startedAt: '2026-11-17T08:20:00Z',
      finishedAt: '2026-11-17T08:22:40Z',
      tasks: [
        { chapter: 1, status: 'completed', subtasks: segments(10, 0, 0) },
        { chapter: 2, status: 'completed', subtasks: segments(8, 0, 0) },
        {
          chapter: 3,
          status: 'failed',
          error: 'TTS model is not loaded: vieneu-v2',
          subtasks: [...segments(4, 0, 0), 'failed', 'failed', 'cancelled', 'running'],
        },
        { chapter: 4, status: 'cancelled', subtasks: segments(0, 0, 6) },
      ],
    }),
    pipelineOf({
      id: 13,
      novelId: 2,
      kind: 'analysis',
      target: 'Knowledge',
      status: 'completed',
      startedAt: '2026-11-17T07:55:00Z',
      finishedAt: '2026-11-17T08:03:18Z',
      tasks: chapters(1, 18, 'completed'),
    }),
    pipelineOf({
      id: 12,
      novelId: 1,
      kind: 'exporter',
      target: EXPORT_NAME,
      status: 'completed',
      startedAt: '2026-11-16T22:10:00Z',
      finishedAt: '2026-11-16T22:31:45Z',
      tasks: [
        {
          chapter: 1,
          label: EXPORT_NAME,
          status: 'completed',
          stages: ['completed', 'completed', 'completed'],
        },
      ],
    }),
    pipelineOf({
      id: 11,
      novelId: 1,
      kind: 'storybookImages',
      target: 'Storybook',
      status: 'completed',
      startedAt: '2026-11-16T20:40:00Z',
      finishedAt: '2026-11-16T20:52:10Z',
      tasks: [
        { chapter: 1, status: 'completed', noun: 'Beat', subtasks: segments(4, 0, 0) },
        {
          chapter: 2,
          status: 'completed',
          noun: 'Beat',
          subtasks: [
            ...segments(3, 0, 0),
            { status: 'completed', attempts: 3, issues: ['Bàn tay trái có sáu ngón.'] },
          ],
        },
      ],
    }),
    ...pipelineHistory(),
  ];
}
