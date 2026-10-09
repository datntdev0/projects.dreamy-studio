import { PipelineSnapshot, TaskRequest } from '@services/models/pipeline.models';
import { StorybookChapter } from '@services/models/storybook.models';

import { StorybookRunRange, StorybookRunScope } from './storybook.models';

export const STORYBOOK_RUN_SCOPES: StorybookRunScope[] = ['missing', 'range', 'all'];
export const STORYBOOK_RUN_ATTEMPTS: number[] = [0, 1, 2, 3];
export const DEFAULT_RUN_ATTEMPTS = 2;

export function clampChapterNo(value: number, chapters: StorybookChapter[]): number {
  if (chapters.length === 0) {
    return 1;
  }
  const first = chapters[0].no;
  const last = chapters[chapters.length - 1].no;
  return Math.min(last, Math.max(first, Math.round(value) || first));
}

export function busyChapterIds(
  pipelines: PipelineSnapshot[],
  projectId: number,
  kind: string,
): string[] {
  const out: string[] = [];
  for (const pipeline of pipelines) {
    if (pipeline.kind === kind && pipeline.projectId === projectId) {
      out.push(...pipeline.tasks.map(taskChapterId));
    }
  }
  return out;
}

export function inRunRange(chapter: StorybookChapter, range: StorybookRunRange): boolean {
  if (range.scope !== 'range') {
    return true;
  }
  const low = Math.min(range.fromNo, range.toNo);
  const high = Math.max(range.fromNo, range.toNo);
  return chapter.no >= low && chapter.no <= high;
}

export function presetRunRange<T extends StorybookRunRange>(
  draft: T,
  chapters: StorybookChapter[],
  missing: number[],
): T {
  return {
    ...draft,
    scope: missing.length > 0 ? 'missing' : 'range',
    fromNo: missing[0] ?? chapters[0]?.no ?? 1,
    toNo: missing[missing.length - 1] ?? chapters[chapters.length - 1]?.no ?? 1,
  };
}

export function chapterTask(chapter: StorybookChapter): TaskRequest {
  return { chapterId: chapter.id, label: chapter.title };
}

export function chapterNo(chapter: StorybookChapter): number {
  return chapter.no;
}

function taskChapterId(task: { chapterId: string }): string {
  return task.chapterId;
}
