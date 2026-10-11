import { engineName } from '@features/library/library.voices.rules';
import { AudioStart, PreviewRequest, SegmentRequest } from '@services/models/audiobook.models';
import { CloudAccount } from '@services/models/integration.models';
import { LibraryVoice } from '@services/models/library.models';
import { PipelineSnapshot, PipelineSubtask, PipelineTask } from '@services/models/pipeline.models';
import { SubtaskRequest, TaskRequest, TaskStatus } from '@services/models/pipeline.models';
import { ScriptBlock, ScriptUnit } from '@services/models/scripting.models';

import { AudioEnv, CloudBilling, GenerateChapter, GenerateGroup } from './audiobook.models';
import { GeneratePlan } from './audiobook.models';
import { GenerationJob, SegmentState, VoiceAvailability } from './audiobook.models';
import { COST_PER_CHAR, excerptOf, SEGMENT_LABEL_EXCERPT, segmentInfo } from './audiobook.rules';
import { todoBlocks, voicedBlocks, voicingOf } from './audiobook.rules';

export const LOCAL_GROUP = 'local';

export const AUDIO_KIND = 'audio';

export const PREVIEW_FALLBACK_TEXT = 'The lamp keeper climbed the stairs as the tide rolled in.';

export function billingOf(accounts: CloudAccount[], engineId: string): CloudBilling {
  const account = accounts.find((item) => item.id === engineId);
  return account && !account.requiresKey ? 'free' : 'paid';
}

function groupKeyOf(voice: LibraryVoice | null): string {
  return voice && voice.engineKind === 'cloud' ? voice.engine : LOCAL_GROUP;
}

function groupOf(
  key: string,
  availability: VoiceAvailability,
  accounts: CloudAccount[],
): GenerateGroup {
  if (key === LOCAL_GROUP) {
    return { key, kind: 'local', name: '', billing: 'local', chars: 0, cost: 0 };
  }
  return {
    key,
    kind: 'cloud',
    name: engineName(availability.engines, key),
    billing: billingOf(accounts, key),
    chars: 0,
    cost: 0,
  };
}

export function withCost(group: GenerateGroup): GenerateGroup {
  return { ...group, cost: group.billing === 'paid' ? group.chars * COST_PER_CHAR : 0 };
}

export function generateGroups(
  env: AudioEnv,
  availability: VoiceAvailability,
  accounts: CloudAccount[],
  blocks: ScriptBlock[],
): GenerateGroup[] {
  const groups = new Map<string, GenerateGroup>();
  for (const block of blocks) {
    const key = groupKeyOf(voicingOf(env, block).voice);
    const group = groups.get(key) ?? groupOf(key, availability, accounts);
    groups.set(key, { ...group, chars: group.chars + block.text.length });
  }
  return [...groups.values()].map(withCost);
}

export function generateChapterOf(env: AudioEnv, unit: ScriptUnit): GenerateChapter {
  const total = voicedBlocks(unit).length;
  const todo = todoBlocks(env, unit).length;
  return {
    unit,
    total,
    todo,
    complete: total > 0 && todo === 0,
  };
}

export function generateChaptersOf(env: AudioEnv, units: ScriptUnit[]): GenerateChapter[] {
  return units.filter((unit) => unit.blocks !== null).map((unit) => generateChapterOf(env, unit));
}

function countStates(
  env: AudioEnv,
  unit: ScriptUnit,
  blocks: ScriptBlock[],
  states: SegmentState[],
): number {
  return blocks.filter((block) => states.includes(segmentInfo(env, unit, block).state)).length;
}

function sumStates(
  env: AudioEnv,
  units: ScriptUnit[],
  blocks: ScriptBlock[][],
  states: SegmentState[],
): number {
  return units.reduce((sum, unit, index) => sum + countStates(env, unit, blocks[index], states), 0);
}

export function blocksToGenerate(
  env: AudioEnv,
  unit: ScriptUnit,
  overwrite: boolean,
): ScriptBlock[] {
  return overwrite ? voicedBlocks(unit) : todoBlocks(env, unit);
}

export function generatePlanOf(
  env: AudioEnv,
  availability: VoiceAvailability,
  accounts: CloudAccount[],
  units: ScriptUnit[],
  overwrite = false,
): GeneratePlan {
  const todo = units.map((unit) => blocksToGenerate(env, unit, overwrite));
  const blocks = todo.flat();
  const groups = generateGroups(env, availability, accounts, blocks);
  return {
    unitIds: units.map((unit) => unit.id),
    segments: blocks.length,
    regenerated: sumStates(env, units, todo, ['stale']),
    overwritten: sumStates(env, units, todo, ['done']),
    groups,
    cost: groups.reduce((sum, group) => sum + group.cost, 0),
  };
}

export function segmentRequestOf(env: AudioEnv, block: ScriptBlock): SegmentRequest | null {
  const { speaker, voice, speed } = voicingOf(env, block);
  if (!voice) {
    return null;
  }
  return {
    text: block.text,
    speaker: speaker ? speaker.id : null,
    voice: voice.id,
    speed,
    paren: block.paren,
  };
}

export function previewRequestOf(voice: LibraryVoice, speed: number): PreviewRequest {
  return { voiceId: voice.id, speed, text: voice.sampleText || PREVIEW_FALLBACK_TEXT };
}

function segmentLabelOf(env: AudioEnv, block: ScriptBlock): string {
  const { speaker } = voicingOf(env, block);
  const excerpt = excerptOf(block.text, SEGMENT_LABEL_EXCERPT);
  return speaker ? `${speaker.name} · ${excerpt}` : excerpt;
}

function unitTaskOf(unit: ScriptUnit, subtasks: SubtaskRequest[]): TaskRequest {
  const label = unit.title.trim();
  return label ? { chapterId: unit.id, label, subtasks } : { chapterId: unit.id, subtasks };
}

function appendStart(
  env: AudioEnv,
  overwrite: boolean,
  start: AudioStart,
  unit: ScriptUnit,
): AudioStart {
  const subtasks: SubtaskRequest[] = [];
  for (const block of blocksToGenerate(env, unit, overwrite)) {
    const request = segmentRequestOf(env, block);
    if (request) {
      subtasks.push({ id: block.id, label: segmentLabelOf(env, block) });
      start.requests[block.id] = request;
    }
  }
  if (subtasks.length > 0) {
    start.tasks.push(unitTaskOf(unit, subtasks));
  }
  return start;
}

export function audioStartOf(env: AudioEnv, units: ScriptUnit[], overwrite = false): AudioStart {
  const empty: AudioStart = { tasks: [], requests: {} };
  return units.reduce(appendStart.bind(null, env, overwrite), empty);
}

export function segmentCountOf(start: AudioStart): number {
  return Object.keys(start.requests).length;
}

function isPending(status: TaskStatus): boolean {
  return status === 'queued' || status === 'running';
}

function subtaskJobOf(task: PipelineTask, subtask: PipelineSubtask): GenerationJob {
  return { unitId: task.chapterId, blockId: subtask.id, active: subtask.status === 'running' };
}

function legacyJobsOf(task: PipelineTask): GenerationJob[] {
  return task.segmentId === null
    ? []
    : [{ unitId: task.chapterId, blockId: task.segmentId, active: task.status === 'running' }];
}

function isPendingSubtask(subtask: PipelineSubtask): boolean {
  return isPending(subtask.status);
}

function taskJobsOf(task: PipelineTask): GenerationJob[] {
  if (!isPending(task.status)) {
    return [];
  }
  if (task.subtasks.length === 0) {
    return legacyJobsOf(task);
  }
  return task.subtasks.filter(isPendingSubtask).map(subtaskJobOf.bind(null, task));
}

function collectJobs(pipeline: PipelineSnapshot, jobs: GenerationJob[]): void {
  for (const task of pipeline.tasks) {
    jobs.push(...taskJobsOf(task));
  }
}

export function audioJobsOf(pipelines: PipelineSnapshot[], projectId: number): GenerationJob[] {
  const jobs: GenerationJob[] = [];
  for (const pipeline of pipelines) {
    if (pipeline.kind === AUDIO_KIND && pipeline.projectId === projectId) {
      collectJobs(pipeline, jobs);
    }
  }
  return jobs;
}

export function findPipelineTask(
  pipelines: PipelineSnapshot[],
  pipelineId: number,
  taskId: number,
): PipelineTask | undefined {
  const pipeline = pipelines.find((item) => item.id === pipelineId);
  return pipeline?.tasks.find((task) => task.id === taskId);
}

function isNewlySettled(
  before: PipelineSubtask[],
  status: TaskStatus,
  subtask: PipelineSubtask,
): boolean {
  return (
    subtask.status === status &&
    !before.some((item) => item.id === subtask.id && item.status === status)
  );
}

export function newlySettledSubtasks(
  previous: PipelineTask | undefined,
  task: PipelineTask,
  status: TaskStatus,
): PipelineSubtask[] {
  return task.subtasks.filter(isNewlySettled.bind(null, previous?.subtasks ?? [], status));
}

export function isNewlyFailedStep(previous: PipelineTask | undefined, task: PipelineTask): boolean {
  return (
    task.status === 'failed' &&
    previous?.status !== 'failed' &&
    !task.subtasks.some((subtask) => subtask.status === 'failed')
  );
}

export function pipelineUnits(pipeline: PipelineSnapshot): string[] {
  const units: string[] = [];
  for (const task of pipeline.tasks) {
    if (!units.includes(task.chapterId)) {
      units.push(task.chapterId);
    }
  }
  return units;
}
