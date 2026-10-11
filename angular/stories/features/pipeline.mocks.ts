import { computed, inject, Provider, signal } from '@angular/core';
import { PipelineChapter, PipelineTally } from '@features/pipeline/pipeline.models';
import { kindKey, stepNounKey, subtaskNounKey } from '@features/pipeline/pipeline.rules';
import { PipelineService } from '@features/pipeline/pipeline.service';
import { NovelError } from '@services/models/novel.models';
import { PipelineSnapshot, PipelineTask, totalsOf } from '@services/models/pipeline.models';
import { LanguageService } from '@shared/language/language.service';

import { LANTERN_CHAPTERS } from '../screens/novel-translation.fixtures';
import { NOVEL_NAMES, PROJECT_NAMES } from './pipeline.fixtures';

export interface PipelineScenario {
  pipelines?: PipelineSnapshot[];
  running?: PipelineSnapshot[];
  selectedId?: number | null;
  loaded?: boolean;
  error?: NovelError | null;
}

function chapterOf(_pipeline: PipelineSnapshot, chapterId: string): PipelineChapter {
  const seq = Number(chapterId.slice(3));
  return { seq, title: LANTERN_CHAPTERS[seq - 1]?.title ?? '' };
}

function ownerName(pipeline: PipelineSnapshot): string {
  if (pipeline.projectId !== null) {
    return PROJECT_NAMES[pipeline.projectId] ?? `#${pipeline.projectId}`;
  }
  const novelId = pipeline.novelId ?? 0;
  return NOVEL_NAMES[novelId] ?? `#${novelId}`;
}

function taskTag(pipeline: PipelineSnapshot, task: PipelineTask): string {
  return task.label || `Ch.${chapterOf(pipeline, task.chapterId).seq}`;
}

function serviceMock(
  scenario: PipelineScenario,
  language: LanguageService,
): Partial<PipelineService> {
  const running = signal(scenario.running ?? []);
  const history = signal([...(scenario.running ?? []), ...(scenario.pipelines ?? [])]);
  const selectedId = signal<number | null>(scenario.selectedId ?? null);
  const selected = computed(() => history().find((item) => item.id === selectedId()) ?? null);
  return {
    loaded: signal(scenario.loaded ?? true),
    loading: signal(false),
    error: signal(scenario.error ?? null),
    selectedId,
    running,
    history,
    selected,
    totals: computed(() => totalsOf(running())),
    now: signal(Date.now()),
    rerunning: signal(false),
    maxTasks: signal(5),
    ownerName,
    chapterOf,
    taskTag,
    taskLabel: taskTag,
    kindLabel: (kind) => {
      const key = kindKey(kind);
      return key ? language.translate(key) : kind;
    },
    stepNoun: (kind) => language.translate(stepNounKey(kind)),
    subtaskNoun: (kind) => {
      const key = subtaskNounKey(kind);
      return key ? language.translate(key) : '';
    },
    tallyText: (tally: PipelineTally, noun: string) =>
      language.translate('pipeline.count.of', { done: tally.done, total: tally.total, noun }),
    load: () => Promise.resolve(),
    select: (id) => selectedId.set(id),
    openLog: (id) => selectedId.set(id),
    cancel: () => Promise.resolve(),
  };
}

export function pipelineProvider(scenario: PipelineScenario = {}): Provider {
  return {
    provide: PipelineService,
    useFactory: () => serviceMock(scenario, inject(LanguageService)),
  };
}
