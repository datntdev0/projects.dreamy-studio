import { PipelineTask, TaskRequest } from '@services/models/pipeline.models';

import { CharacterBook, CharacterSheetTask, SheetRef, SheetTarget } from './character.models';
import { activeSheet, baseOutfit, findTarget, hasPrompt, refOfKey } from './character.rules';
import { taskKey } from './character.rules';

export const CHARACTER_KIND = 'character';

export function sheetTaskOf(book: CharacterBook, target: SheetTarget): CharacterSheetTask {
  const base = baseOutfit(target.character);
  return {
    key: taskKey(target.characterId, target.outfitId),
    characterId: target.characterId,
    outfitId: target.outfitId,
    engine: book.engine,
    prompt: target.outfit.prompt.trim(),
    referencePath: target.outfit.base ? null : (activeSheet(base)?.path ?? null),
  };
}

function tasksOfRef(book: CharacterBook, ref: SheetRef): CharacterSheetTask[] {
  const target = findTarget(book, ref);
  return target && hasPrompt(target.outfit) ? [sheetTaskOf(book, target)] : [];
}

export function sheetTasks(book: CharacterBook, refs: SheetRef[]): CharacterSheetTask[] {
  return refs.flatMap(tasksOfRef.bind(null, book));
}

export function taskRequestOf(sheet: CharacterSheetTask): TaskRequest {
  return { chapterId: sheet.key, passage: null };
}

export function refsOfTasks(book: CharacterBook, tasks: PipelineTask[]): SheetRef[] {
  const refs: SheetRef[] = [];
  for (const task of tasks) {
    const ref = refOfKey(book, task.chapterId);
    if (ref) {
      refs.push(ref);
    }
  }
  return refs;
}
