import { PipelineSnapshot, PipelineStartRequest } from '@services/models/pipeline.models';
import { TaskRequest } from '@services/models/pipeline.models';
import { StorybookChapter } from '@services/models/storybook.models';
import { LanguageKey } from '@shared/language/language.models';

import { StorybookBeatsDraft, StorybookBeatsPlan, StorybookBeatsScope } from './storybook.models';

export const STORYBOOK_BEATS_KIND = 'storybookBeats';
export const STORYBOOK_BEATS_SCOPES: StorybookBeatsScope[] = ['missing', 'range', 'all'];
export const STORYBOOK_BEAT_SECONDS: number[] = [6, 8, 12, 20];
export const STORYBOOK_BEATS_ATTEMPTS: number[] = [0, 1, 2, 3];
export const DEFAULT_BEAT_SECONDS = 8;
export const DEFAULT_BEATS_ATTEMPTS = 2;

export const STORYBOOK_BEATS_SCOPE_KEYS: Record<StorybookBeatsScope, LanguageKey> = {
  missing: 'storybook.beats.scope.missing',
  range: 'storybook.beats.scope.range',
  all: 'storybook.beats.scope.all',
};

export function emptyBeatsDraft(): StorybookBeatsDraft {
  return {
    scope: 'missing',
    fromNo: 1,
    toNo: 1,
    overwrite: false,
    beatSeconds: DEFAULT_BEAT_SECONDS,
    maxAttempts: DEFAULT_BEATS_ATTEMPTS,
  };
}

export function hasAudio(chapter: StorybookChapter): boolean {
  return chapter.blocks.length > 0;
}

export function clampChapterNo(value: number, chapters: StorybookChapter[]): number {
  if (chapters.length === 0) {
    return 1;
  }
  const first = chapters[0].no;
  const last = chapters[chapters.length - 1].no;
  return Math.min(last, Math.max(first, Math.round(value) || first));
}

export function busyBeatChapterIds(pipelines: PipelineSnapshot[], projectId: number): string[] {
  const out: string[] = [];
  for (const pipeline of pipelines) {
    if (isBeatsPipelineOf(projectId, pipeline)) {
      out.push(...pipeline.tasks.map(taskChapterId));
    }
  }
  return out;
}

export function planBeats(
  chapters: StorybookChapter[],
  busy: string[],
  draft: StorybookBeatsDraft,
): StorybookBeatsPlan {
  const plan: StorybookBeatsPlan = { run: [], keep: [], busy: [], silent: [], missing: [] };
  for (const chapter of chapters) {
    const isBusy = busy.includes(chapter.id);
    const isDone = chapter.beats.length > 0;
    const isReady = hasAudio(chapter);
    if (isReady && !isBusy && !isDone) {
      plan.missing.push(chapter.no);
    }
    if (!inScope(chapter, draft) || (draft.scope === 'missing' && (isDone || isBusy))) {
      continue;
    }
    if (!isReady) {
      plan.silent.push(chapter.no);
    } else if (isBusy) {
      plan.busy.push(chapter.no);
    } else if (isDone && !draft.overwrite) {
      plan.keep.push(chapter.no);
    } else {
      plan.run.push(chapter);
    }
  }
  return plan;
}

export function presetBeatsScope(
  draft: StorybookBeatsDraft,
  chapters: StorybookChapter[],
  plan: StorybookBeatsPlan,
): StorybookBeatsDraft {
  const missing = plan.missing;
  return {
    ...draft,
    scope: missing.length > 0 ? 'missing' : 'range',
    fromNo: missing[0] ?? chapters[0]?.no ?? 1,
    toNo: missing[missing.length - 1] ?? chapters[chapters.length - 1]?.no ?? 1,
  };
}

export function beatsRequestOf(
  projectId: number,
  draft: StorybookBeatsDraft,
  chapters: StorybookChapter[],
): PipelineStartRequest {
  return {
    kind: STORYBOOK_BEATS_KIND,
    projectId,
    tasks: chapters.map(toTaskRequest),
    params: {
      beatSeconds: draft.beatSeconds,
      maxAttempts: draft.maxAttempts,
    },
  };
}

function isBeatsPipelineOf(projectId: number, pipeline: PipelineSnapshot): boolean {
  return pipeline.kind === STORYBOOK_BEATS_KIND && pipeline.projectId === projectId;
}

function taskChapterId(task: { chapterId: string }): string {
  return task.chapterId;
}

function inScope(chapter: StorybookChapter, draft: StorybookBeatsDraft): boolean {
  if (draft.scope !== 'range') {
    return true;
  }
  const low = Math.min(draft.fromNo, draft.toNo);
  const high = Math.max(draft.fromNo, draft.toNo);
  return chapter.no >= low && chapter.no <= high;
}

function toTaskRequest(chapter: StorybookChapter): TaskRequest {
  return { chapterId: chapter.id, label: chapter.title };
}
