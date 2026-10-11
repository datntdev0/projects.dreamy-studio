import { PipelineStartRequest, SubtaskRequest } from '@services/models/pipeline.models';
import { TaskRequest } from '@services/models/pipeline.models';
import { StorybookBeat, StorybookChapter } from '@services/models/storybook.models';
import { LanguageKey } from '@shared/language/language.models';

import { StorybookImagesDraft, StorybookImagesPlan, StorybookRunScope } from './storybook.models';
import { missingBeats } from './storybook.rules';
import { chapterTask, DEFAULT_RUN_ATTEMPTS, inRunRange } from './storybook.run.rules';

export const STORYBOOK_IMAGES_KIND = 'storybookImages';

export const STORYBOOK_IMAGES_SCOPE_KEYS: Record<StorybookRunScope, LanguageKey> = {
  missing: 'storybook.images.scope.missing',
  range: 'storybook.images.scope.range',
  all: 'storybook.images.scope.all',
};

export function emptyImagesDraft(): StorybookImagesDraft {
  return {
    scope: 'missing',
    fromNo: 1,
    toNo: 1,
    redraw: false,
    engine: 'codex',
    maxAttempts: DEFAULT_RUN_ATTEMPTS,
  };
}

export function planImages(
  chapters: StorybookChapter[],
  busy: string[],
  draft: StorybookImagesDraft,
): StorybookImagesPlan {
  const plan: StorybookImagesPlan = {
    run: [],
    done: [],
    busy: [],
    empty: [],
    missing: [],
    images: 0,
  };
  for (const chapter of chapters) {
    const isBusy = busy.includes(chapter.id);
    const hasBeats = chapter.beats.length > 0;
    const pending = missingBeats(chapter).length;
    if (hasBeats && pending > 0 && !isBusy) {
      plan.missing.push(chapter.no);
    }
    if (!inRunRange(chapter, draft) || (draft.scope === 'missing' && (pending === 0 || isBusy))) {
      continue;
    }
    const images = beatsToDraw(chapter, draft.redraw).length;
    if (!hasBeats) {
      plan.empty.push(chapter.no);
    } else if (isBusy) {
      plan.busy.push(chapter.no);
    } else if (images === 0) {
      plan.done.push(chapter.no);
    } else {
      plan.run.push(chapter);
      plan.images += images;
    }
  }
  return plan;
}

export function imagesRequestOf(
  projectId: number,
  draft: StorybookImagesDraft,
  chapters: StorybookChapter[],
): PipelineStartRequest {
  return {
    kind: STORYBOOK_IMAGES_KIND,
    projectId,
    tasks: chapters.map(imagesTaskOf.bind(null, draft.redraw)),
    params: {
      engine: draft.engine,
      redraw: draft.redraw,
      maxAttempts: draft.maxAttempts,
    },
  };
}

function beatsToDraw(chapter: StorybookChapter, redraw: boolean): StorybookBeat[] {
  return redraw ? chapter.beats : missingBeats(chapter);
}

function beatSubtask(beat: StorybookBeat): SubtaskRequest {
  return { id: `beat-${beat.no}`, label: `Beat ${beat.no}` };
}

function imagesTaskOf(redraw: boolean, chapter: StorybookChapter): TaskRequest {
  return { ...chapterTask(chapter), subtasks: beatsToDraw(chapter, redraw).map(beatSubtask) };
}
