import { PickerOption } from '@components/picker';
import { PromptValues } from '@services/models/prompt.models';
import { CastMember, ScriptUnit, speakerClass } from '@services/models/scripting.models';

import { AssetPick, ChapterProgress, ChapterRow, ChapterStatus } from './storyboard.models';
import { EngineOption } from './storyboard.models';
import { FigureColor, FigureColorOption, FrameCell } from './storyboard.models';
import { SelectedFrame, SelectedScene, SheetLayout } from './storyboard.models';
import { Storyboard, StoryboardChapter, StoryboardCharacter } from './storyboard.models';
import { StoryboardFrameRef, StoryboardScene } from './storyboard.models';
import { StoryboardView } from './storyboard.models';

export const SHEET_LAYOUT: SheetLayout = { rows: 3, cols: 3 };

export const SHEET_PANELS = SHEET_LAYOUT.rows * SHEET_LAYOUT.cols;

export const STORYBOARD_ENGINES: EngineOption[] = [
  { id: 'flow', labelKey: 'common.googleFlow' },
  { id: 'codex', labelKey: 'canvas.engine.gpt.name' },
];

export function engineOptions(labelOf: (option: EngineOption) => string): PickerOption[] {
  return STORYBOARD_ENGINES.map((option) => ({ value: option.id, label: labelOf(option) }));
}

export const EMPTY_BOARD_VIEW: StoryboardView = {
  tab: 'sketch',
  chapterId: null,
  scene: null,
  frame: null,
  focus: null,
};

const FIGURE_COLORS: FigureColorOption[] = [
  { color: 'purple', labelKey: 'storyboard.color.purple' },
  { color: 'orange', labelKey: 'storyboard.color.orange' },
  { color: 'blue', labelKey: 'storyboard.color.blue' },
  { color: 'green', labelKey: 'storyboard.color.green' },
  { color: 'yellow', labelKey: 'storyboard.color.yellow' },
  { color: 'red', labelKey: 'storyboard.color.red' },
];

export function hasDescription(scene: StoryboardScene): boolean {
  return scene.description.trim().length > 0;
}
export function editedStale(scene: StoryboardScene): boolean {
  return scene.stale || scene.sheet.state === 'done';
}

function isFigure(member: CastMember): boolean {
  return member.kind !== 'narrator';
}

function characterOf(member: CastMember): StoryboardCharacter {
  const count = FIGURE_COLORS.length;
  const option = FIGURE_COLORS[((member.c % count) + count) % count];
  return {
    id: member.id,
    name: member.name,
    color: option.color,
    colorKey: option.labelKey,
    swatch: speakerClass(member),
  };
}

export function storyboardCharacters(cast: CastMember[]): StoryboardCharacter[] {
  return cast.filter(isFigure).map(characterOf);
}

function mentions(text: string, name: string): boolean {
  return text.toLocaleLowerCase().includes(name.trim().toLocaleLowerCase());
}

function isMentioned(description: string, character: StoryboardCharacter): boolean {
  return character.name.trim().length > 0 && mentions(description, character.name);
}

const SHEET_NO_LOCATION = 'Not specified, infer it from the scene description.';
const SHEET_LOCATION_IMAGE =
  'Use Image 3 as the location reference: redraw its architecture, layout and key set pieces ' +
  'as the monochrome lineart background of every panel.';
const SHEET_LOCATION_TEXT = 'Draw the backgrounds of every panel in this location.';

function figureOf(character: StoryboardCharacter): FigureColor {
  return { name: character.name, color: character.color };
}

function isSceneFigure(scene: StoryboardScene, character: StoryboardCharacter): boolean {
  return isMentioned(scene.description, character) || scene.outfits[character.id] !== undefined;
}

function castedCharacter(characters: StoryboardCharacter[], id: string): StoryboardCharacter[] {
  return characters.filter((character) => character.id === id);
}

export function sceneFigures(
  scene: StoryboardScene,
  characters: StoryboardCharacter[],
): FigureColor[] {
  const members =
    scene.cast === null
      ? characters.filter(isSceneFigure.bind(null, scene))
      : scene.cast.flatMap(castedCharacter.bind(null, characters));
  return members.map(figureOf);
}

function characterLine(figure: FigureColor): string {
  return `- ${figure.name.trim()}: ${figure.color}`;
}

export function sheetPromptValues(
  scene: StoryboardScene,
  characters: StoryboardCharacter[],
  hasLocationImage: boolean,
): PromptValues {
  return {
    'scene.title': scene.title.trim(),
    'scene.description': scene.description.trim(),
    'scene.location': scene.setting?.name.trim() || SHEET_NO_LOCATION,
    'location.reference': hasLocationImage ? SHEET_LOCATION_IMAGE : SHEET_LOCATION_TEXT,
    characters: sceneFigures(scene, characters).map(characterLine).join('\n'),
    'panels.max': String(SHEET_PANELS),
  };
}

function cellState(scene: StoryboardScene, index: number, rendering: boolean): FrameCell {
  const frame = scene.frames.find((item) => item.index === index) ?? null;
  if (rendering) {
    return { index, frame: null, state: 'loading' };
  }
  if (frame) {
    return { index, frame, state: 'frame' };
  }
  return { index, frame: null, state: isRendered(scene) ? 'unused' : 'empty' };
}

export function frameCells(scene: StoryboardScene, rendering: boolean): FrameCell[] {
  return Array.from({ length: SHEET_PANELS }, (_, index) => cellState(scene, index, rendering));
}

export function isRendered(scene: StoryboardScene): boolean {
  return scene.sheet.state === 'done' && scene.frames.length > 0;
}

function chapterStatus(progress: Omit<ChapterProgress, 'status'>): ChapterStatus {
  if (progress.scenes > 0 && progress.rendered === progress.scenes) {
    return 'done';
  }
  return progress.planned > 0 || progress.rendered > 0 ? 'doing' : 'idle';
}

export function progressOf(chapter: StoryboardChapter): ChapterProgress {
  const counts = {
    scenes: chapter.scenes.length,
    planned: chapter.scenes.filter(hasDescription).length,
    rendered: chapter.scenes.filter(isRendered).length,
    frames: chapter.scenes.reduce(sumFrames, 0),
  };
  return { ...counts, status: chapterStatus(counts) };
}

function sumFrames(total: number, scene: StoryboardScene): number {
  return total + scene.frames.length;
}

export function activeChapter(
  board: Storyboard,
  chapterId: string | null,
): StoryboardChapter | null {
  return board.chapters.find((chapter) => chapter.id === chapterId) ?? board.chapters[0] ?? null;
}

export function chapterRows(board: Storyboard, active: StoryboardChapter | null): ChapterRow[] {
  return board.chapters.map((chapter) => ({
    chapter,
    progress: progressOf(chapter),
    active: chapter.id === active?.id,
  }));
}

export function findScene(board: Storyboard, sceneId: string): StoryboardScene | null {
  for (const chapter of board.chapters) {
    const scene = chapter.scenes.find((item) => item.id === sceneId);
    if (scene) {
      return scene;
    }
  }
  return null;
}

export function sceneNo(chapter: StoryboardChapter, sceneId: string): string {
  return `${chapter.no}.${chapter.scenes.findIndex((scene) => scene.id === sceneId) + 1}`;
}

export function chapterOfScene(board: Storyboard, sceneId: string): StoryboardChapter | null {
  return board.chapters.find((item) => item.scenes.some((scene) => scene.id === sceneId)) ?? null;
}

export function sceneNoIn(board: Storyboard, sceneId: string): string {
  const chapter = chapterOfScene(board, sceneId);
  return chapter ? sceneNo(chapter, sceneId) : '';
}

export function selectedScene(board: Storyboard, view: StoryboardView): SelectedScene | null {
  const sceneId = view.frame?.sceneId ?? view.scene;
  const scene = sceneId ? findScene(board, sceneId) : null;
  return scene ? { scene, sceneNo: sceneNoIn(board, scene.id) } : null;
}

export function selectedFrame(
  board: Storyboard,
  ref: StoryboardFrameRef | null,
): SelectedFrame | null {
  const scene = ref ? findScene(board, ref.sceneId) : null;
  const frame = scene?.frames.find((item) => item.index === ref?.index);
  if (!scene || !frame) {
    return null;
  }
  return {
    scene,
    sceneNo: sceneNoIn(board, scene.id),
    frame,
  };
}

function mapChapters(
  board: Storyboard,
  update: (chapter: StoryboardChapter) => StoryboardChapter,
): Storyboard {
  return { ...board, chapters: board.chapters.map(update) };
}

function patchIn(
  sceneId: string,
  patch: Partial<StoryboardScene>,
  chapter: StoryboardChapter,
): StoryboardChapter {
  return {
    ...chapter,
    scenes: chapter.scenes.map((scene) => (scene.id === sceneId ? { ...scene, ...patch } : scene)),
  };
}

export function patchScene(
  board: Storyboard,
  sceneId: string,
  patch: Partial<StoryboardScene>,
): Storyboard {
  return mapChapters(board, patchIn.bind(null, sceneId, patch));
}

function appendIn(
  chapterId: string,
  scene: StoryboardScene,
  chapter: StoryboardChapter,
): StoryboardChapter {
  return chapter.id === chapterId ? { ...chapter, scenes: [...chapter.scenes, scene] } : chapter;
}

export function appendScene(
  board: Storyboard,
  chapterId: string,
  scene: StoryboardScene,
): Storyboard {
  return mapChapters(board, appendIn.bind(null, chapterId, scene));
}

function removeIn(sceneId: string, chapter: StoryboardChapter): StoryboardChapter {
  return { ...chapter, scenes: chapter.scenes.filter((scene) => scene.id !== sceneId) };
}

export function removeScene(board: Storyboard, sceneId: string): Storyboard {
  return mapChapters(board, removeIn.bind(null, sceneId));
}

function withoutScenes(chapter: StoryboardChapter): StoryboardChapter {
  return { ...chapter, scenes: [] };
}

export function clearedBoard(board: Storyboard): Storyboard {
  return mapChapters(board, withoutScenes);
}

export function newScene(id: string): StoryboardScene {
  return {
    id,
    title: '',
    description: '',
    prompt: '',
    stale: false,
    sheet: { state: 'none', path: null },
    frames: [],
    setting: null,
    cast: null,
    outfits: {},
  };
}

function normalizedScene(scene: StoryboardScene): StoryboardScene {
  return {
    ...scene,
    setting: scene.setting ?? null,
    cast: scene.cast ?? null,
    outfits: scene.outfits ?? {},
  };
}

function normalizedChapter(chapter: StoryboardChapter): StoryboardChapter {
  return { ...chapter, scenes: chapter.scenes.map(normalizedScene) };
}

export function normalizedBoard(board: Storyboard): Storyboard {
  return mapChapters(board, normalizedChapter);
}

export function withOutfit(
  outfits: Record<string, AssetPick>,
  characterId: string,
  pick: AssetPick | null,
): Record<string, AssetPick> {
  const rest = Object.fromEntries(Object.entries(outfits).filter(([id]) => id !== characterId));
  return pick ? { ...rest, [characterId]: pick } : rest;
}

export function castPatch(scene: StoryboardScene, cast: string[]): Partial<StoryboardScene> {
  const kept = new Set(cast);
  const outfits = Object.fromEntries(Object.entries(scene.outfits).filter(([id]) => kept.has(id)));
  return { cast, outfits };
}

function isPending(scene: StoryboardScene): boolean {
  return hasDescription(scene) && (!isRendered(scene) || scene.stale);
}

export function pendingScenes(chapter: StoryboardChapter): StoryboardScene[] {
  return chapter.scenes.filter(isPending);
}

function titledChapter(chapter: StoryboardChapter, units: ScriptUnit[]): StoryboardChapter {
  const unit = units.find((item) => item.id === chapter.id);
  if (!unit || (unit.title === chapter.title && unit.no === chapter.no)) {
    return chapter;
  }
  return { ...chapter, title: unit.title, no: unit.no };
}

export function withUnitTitles(board: Storyboard, units: ScriptUnit[]): Storyboard {
  const chapters = board.chapters.map((chapter) => titledChapter(chapter, units));
  return chapters.every((chapter, index) => chapter === board.chapters[index])
    ? board
    : { ...board, chapters };
}
