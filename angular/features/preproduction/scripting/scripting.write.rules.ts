import { ChapterRow } from '@services/models/novel.models';
import { PipelineSnapshot, PipelineStartRequest } from '@services/models/pipeline.models';
import { TaskRequest } from '@services/models/pipeline.models';
import { Script, ScriptUnit } from '@services/models/scripting.models';
import { LanguageKey } from '@shared/language/language.models';

import { ScriptNarration, ScriptWriteDraft, ScriptWritePlan } from './scripting.models';
import { ScriptWriteScope } from './scripting.models';
import { hasContent } from './scripting.rules';

export const SCRIPT_WRITE_KIND = 'script';
export const SCRIPT_WRITE_SCOPES: ScriptWriteScope[] = ['missing', 'range', 'all'];
export const SCRIPT_NARRATIONS: ScriptNarration[] = ['narrator', 'cast'];
export const SCRIPT_WRITE_ATTEMPTS: number[] = [0, 1, 2, 3];
export const DEFAULT_WRITE_ATTEMPTS = 2;

export const SCRIPT_WRITE_SCOPE_KEYS: Record<ScriptWriteScope, LanguageKey> = {
  missing: 'scripting.write.scope.missing',
  range: 'scripting.write.scope.range',
  all: 'scripting.write.scope.all',
};

export const SCRIPT_NARRATION_KEYS: Record<ScriptNarration, LanguageKey> = {
  narrator: 'scripting.write.narration.narrator',
  cast: 'scripting.write.narration.cast',
};

export function emptyWriteDraft(): ScriptWriteDraft {
  return {
    scope: 'missing',
    fromSeq: 1,
    toSeq: 1,
    overwrite: false,
    narration: 'cast',
    heading: true,
    pause: true,
    maxAttempts: DEFAULT_WRITE_ATTEMPTS,
  };
}

export function scriptedChapterIds(script: Script | null): string[] {
  return (script?.units ?? []).filter(isScriptedChapter).map(unitChapterId);
}

export function busyChapterIds(pipelines: PipelineSnapshot[], projectId: number): string[] {
  const out: string[] = [];
  for (const pipeline of pipelines) {
    if (isWritePipelineOf(projectId, pipeline)) {
      out.push(...pipeline.tasks.map(taskChapterId));
    }
  }
  return out;
}

export function planWrite(
  rows: ChapterRow[],
  scripted: string[],
  busy: string[],
  draft: ScriptWriteDraft,
): ScriptWritePlan {
  const plan: ScriptWritePlan = { run: [], keep: [], busy: [], missing: [] };
  for (const row of rows) {
    const isBusy = busy.includes(row.id);
    const isScripted = scripted.includes(row.id);
    if (!isBusy && !isScripted) {
      plan.missing.push(row.seq);
    }
    if (!inScope(row, draft) || (draft.scope === 'missing' && (isScripted || isBusy))) {
      continue;
    }
    if (isBusy) {
      plan.busy.push(row.seq);
    } else if (isScripted && !draft.overwrite) {
      plan.keep.push(row.seq);
    } else {
      plan.run.push(row);
    }
  }
  return plan;
}

export function presetWriteScope(
  draft: ScriptWriteDraft,
  rows: ChapterRow[],
  plan: ScriptWritePlan,
): ScriptWriteDraft {
  const missing = plan.missing;
  return {
    ...draft,
    scope: missing.length > 0 ? 'missing' : 'range',
    fromSeq: missing[0] ?? rows[0]?.seq ?? 1,
    toSeq: missing[missing.length - 1] ?? rows[rows.length - 1]?.seq ?? 1,
  };
}

export function clampSeq(value: number, rows: ChapterRow[]): number {
  if (rows.length === 0) {
    return 1;
  }
  const first = rows[0].seq;
  const last = rows[rows.length - 1].seq;
  return Math.min(last, Math.max(first, Math.round(value) || first));
}

export function sumWords(rows: ChapterRow[]): number {
  return rows.reduce(addWords, 0);
}

export function writeRequestOf(
  projectId: number,
  draft: ScriptWriteDraft,
  rows: ChapterRow[],
  titles: Record<string, string>,
): PipelineStartRequest {
  return {
    kind: SCRIPT_WRITE_KIND,
    projectId,
    tasks: rows.map(toTaskRequest.bind(null, titles)),
    params: {
      narration: draft.narration,
      heading: draft.heading,
      pause: draft.pause,
      maxAttempts: draft.maxAttempts,
    },
  };
}

function isScriptedChapter(unit: ScriptUnit): boolean {
  return unit.chapterId !== null && hasContent(unit);
}

function unitChapterId(unit: ScriptUnit): string {
  return unit.chapterId ?? unit.id;
}

function isWritePipelineOf(projectId: number, pipeline: PipelineSnapshot): boolean {
  return pipeline.kind === SCRIPT_WRITE_KIND && pipeline.projectId === projectId;
}

function taskChapterId(task: { chapterId: string }): string {
  return task.chapterId;
}

function inScope(row: ChapterRow, draft: ScriptWriteDraft): boolean {
  if (draft.scope !== 'range') {
    return true;
  }
  const low = Math.min(draft.fromSeq, draft.toSeq);
  const high = Math.max(draft.fromSeq, draft.toSeq);
  return row.seq >= low && row.seq <= high;
}

function addWords(total: number, row: ChapterRow): number {
  return total + row.wordCount;
}

function toTaskRequest(titles: Record<string, string>, row: ChapterRow): TaskRequest {
  return { chapterId: row.id, label: titles[row.id] ?? row.title };
}
