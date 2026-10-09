import { PipelineStartRequest } from '@services/models/pipeline.models';
import { StorybookChapter } from '@services/models/storybook.models';
import { LanguageKey } from '@shared/language/language.models';

import { StorybookBeatsDraft, StorybookBeatsPlan, StorybookRunScope } from './storybook.models';
import { chapterTask, DEFAULT_RUN_ATTEMPTS, inRunRange } from './storybook.run.rules';

export const STORYBOOK_BEATS_KIND = 'storybookBeats';
export const STORYBOOK_BEAT_SECONDS: number[] = [6, 8, 12, 20];
export const DEFAULT_BEAT_SECONDS = 8;

export const STORYBOOK_BEATS_SCOPE_KEYS: Record<StorybookRunScope, LanguageKey> = {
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
    maxAttempts: DEFAULT_RUN_ATTEMPTS,
  };
}

export function hasAudio(chapter: StorybookChapter): boolean {
  return chapter.blocks.length > 0;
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
    if (!inRunRange(chapter, draft) || (draft.scope === 'missing' && (isDone || isBusy))) {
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

export function beatsRequestOf(
  projectId: number,
  draft: StorybookBeatsDraft,
  chapters: StorybookChapter[],
): PipelineStartRequest {
  return {
    kind: STORYBOOK_BEATS_KIND,
    projectId,
    tasks: chapters.map(chapterTask),
    params: {
      beatSeconds: draft.beatSeconds,
      maxAttempts: draft.maxAttempts,
    },
  };
}
