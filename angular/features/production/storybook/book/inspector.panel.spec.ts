import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Storybook } from '@services/models/storybook.models';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { deferred } from '../../../../testing/deferred';
import { all, commit, eventually, find, flush, isDisabled } from '../../../../testing/dom';
import { pick, press, text, type } from '../../../../testing/dom';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { chapterIdOf } from '../../../../testing/scripting-fixtures';
import { AUDIOBOOK_PROJECT_ID, bareChapter } from '../../../../testing/storybook-fixtures';
import { chapterBlocks } from '../../../../testing/storybook-fixtures';
import { createStorybookWorld, defaultBook } from '../../../../testing/storybook-fixtures';
import { drawnChapter } from '../../../../testing/storybook-fixtures';
import { HARBOR_ID, LIN_ID, SERVER_IMAGE_PREFIX } from '../../../../testing/storybook-fixtures';
import { WEI_ID } from '../../../../testing/storybook-fixtures';
import { storybookBeat, storybookChapter } from '../../../../testing/storybook-fixtures';
import { StorybookWorld } from '../../../../testing/storybook-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { StorybookBookPanel } from './container.panel';
import { StorybookBookInspectorPanel } from './inspector.panel';

interface Screen {
  inspector: ComponentFixture<StorybookBookInspectorPanel>;
  panel: ComponentFixture<StorybookBookPanel>;
}

type Draft = Record<string, unknown>;

const CHAPTER_ONE = chapterIdOf(1);

async function mount(): Promise<Screen> {
  await enterWorkspace();
  const panel = TestBed.createComponent(StorybookBookPanel);
  panel.componentRef.setInput('projectId', AUDIOBOOK_PROJECT_ID);
  const inspector = TestBed.createComponent(StorybookBookInspectorPanel);
  inspector.componentRef.setInput('projectId', AUDIOBOOK_PROJECT_ID);
  await flush(panel);
  await flush(inspector);
  await eventually(inspector, () => expect(find(inspector, 'stb-ins-chapter')).not.toBeNull());
  return { inspector, panel };
}

function worldWith(chapters: Storybook['chapters']): StorybookWorld {
  return createStorybookWorld({ book: { ...defaultBook(), chapters } });
}

async function selectBeat(screen: Screen, no: number): Promise<void> {
  await press(screen.panel, `stb-beat-${no}`);
  await flush(screen.inspector);
}

async function refresh(screen: Screen): Promise<void> {
  await flush(screen.panel);
  await flush(screen.inspector);
}

function optionValues(fixture: ComponentFixture<unknown>, pickerTestId: string): string[] {
  const options = find(fixture, pickerTestId)?.querySelectorAll<HTMLElement>(
    '[data-testid="picker-option"]',
  );
  return Array.from(options ?? []).map((option) => option.dataset['value'] ?? '');
}

function savedBeats(world: StorybookWorld): Draft[] {
  const request = world.ipc.lastArgs('production_storybook_save')?.['request'] as {
    beats: Draft[];
  };
  return request.beats;
}

function beatLabel(world: StorybookWorld, no: number, total: number): string {
  return world.language.translate('storybook.stage.beat', { no, total });
}

function singleBlockBeats() {
  const blocks = chapterBlocks(1);
  return storybookChapter(1, blocks, [
    storybookBeat(1, 'c1b1', 'c1b1', 0, 2000, { image: 'images/s1/a.png' }),
    storybookBeat(2, 'c1b2', 'c1b4', 2000, 8000),
  ]);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('StorybookBookInspectorPanel details', () => {
  it('describes the focused beat and the chapter that holds it', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    const beat = text(screen.inspector, 'stb-ins-kv');
    expect(beat).toContain('0:00 – 0:04');
    expect(beat).toContain(world.language.translate('storybook.seconds', { n: 4 }));
    expect(beat).toContain('c1b1 → c1b2');
    expect(beat).toContain(world.language.translate('storybook.inspector.drawn'));
    const chapter = text(screen.inspector, 'stb-ins-chapter-kv');
    expect(chapter).toContain('1/2');
    expect(chapter).toContain('0:08');
    expect(chapter).toContain(world.language.translate('storybook.seconds', { n: 8 }));
  });

  it('follows the beat that is selected on the board', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    await selectBeat(screen, 2);

    const beat = text(screen.inspector, 'stb-ins-kv');
    expect(beat).toContain('0:04 – 0:08');
    expect(beat).toContain(world.language.translate('storybook.stage.noImage'));
  });

  it('shows only the chapter when it has no beats yet', async () => {
    worldWith([bareChapter(1)]);
    const screen = await mount();

    expect(find(screen.inspector, 'stb-ins-beat')).toBeNull();
    expect(find(screen.inspector, 'stb-edit')).toBeNull();
    expect(text(screen.inspector, 'stb-ins-chapter-kv')).toContain('0/0');
  });
});

describe('StorybookBookInspectorPanel pictures', () => {
  it('generates the picture of the focused beat', async () => {
    const world = createStorybookWorld();
    const screen = await mount();
    await selectBeat(screen, 2);

    await press(screen.inspector, 'stb-actions-generate');
    await eventually(screen.inspector, () =>
      expect(text(screen.inspector, 'stb-ins-kv')).toContain(
        world.language.translate('storybook.inspector.drawn'),
      ),
    );

    expect(world.ipc.lastArgs('production_storybook_render')).toEqual({
      request: {
        projectId: AUDIOBOOK_PROJECT_ID,
        chapterId: CHAPTER_ONE,
        beatNo: 2,
        engine: 'codex',
      },
    });
    await refresh(screen);
    expect(find(screen.panel, 'stb-shot')?.getAttribute('src')).toContain(SERVER_IMAGE_PREFIX);
  });

  it('blocks the actions of a beat while its picture is being generated', async () => {
    const world = createStorybookWorld();
    const gate = deferred<void>();
    world.ipc.on('production_storybook_render', async () => {
      await gate.promise;
      return world.storybook.chapterAt(1);
    });
    const screen = await mount();

    await press(screen.inspector, 'stb-actions-generate');

    expect(isDisabled(screen.inspector, 'stb-actions-generate')).toBe(true);
    expect(isDisabled(screen.inspector, 'stb-actions-upload')).toBe(true);
    expect(isDisabled(screen.inspector, 'stb-actions-clear')).toBe(true);
    gate.resolve();
    await eventually(screen.inspector, () =>
      expect(isDisabled(screen.inspector, 'stb-actions-generate')).toBe(false),
    );
  });

  it('reports a picture that could not be generated', async () => {
    const world = createStorybookWorld();
    world.ipc.fail('production_storybook_render', { code: 'task', detail: 'codex offline' });
    const screen = await mount();

    await press(screen.inspector, 'stb-actions-generate');

    expect(lastToast(world.toasts)).toMatchObject({
      message: `${world.language.translate('storybook.toast.renderFailed')} codex offline`,
      tone: 'danger',
    });
    expect(isDisabled(screen.inspector, 'stb-actions-generate')).toBe(false);
  });

  it('imports the file that was picked for the beat', async () => {
    const world = createStorybookWorld();
    world.storybook.pickNext('C:/pictures/pier.png');
    const screen = await mount();
    await selectBeat(screen, 2);

    await press(screen.inspector, 'stb-actions-upload');
    await eventually(screen.inspector, () =>
      expect(world.ipc.called('production_storybook_import')).toBe(1),
    );

    expect(world.ipc.lastArgs('production_storybook_import')).toEqual({
      request: {
        projectId: AUDIOBOOK_PROJECT_ID,
        chapterId: CHAPTER_ONE,
        beatNo: 2,
        source: { kind: 'file', path: 'C:/pictures/pier.png' },
      },
    });
  });

  it('does nothing when the file dialog is dismissed', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    await press(screen.inspector, 'stb-actions-upload');

    expect(world.ipc.called('production_storybook_pick')).toBe(1);
    expect(world.ipc.called('production_storybook_import')).toBe(0);
  });

  it('reports a file that could not be imported', async () => {
    const world = createStorybookWorld();
    world.storybook.pickNext('C:/pictures/pier.bmp');
    world.ipc.fail('production_storybook_import', {
      code: 'invalid_input',
      detail: 'image must be a png',
    });
    const screen = await mount();

    await press(screen.inspector, 'stb-actions-upload');
    await eventually(screen.inspector, () => expect(lastToast(world.toasts)).toBeDefined());

    expect(lastToast(world.toasts)).toMatchObject({
      message: `${world.language.translate('storybook.toast.importFailed')} image must be a png`,
      tone: 'danger',
    });
  });

  it('removes the picture of a beat and cannot remove a missing one', async () => {
    const world = createStorybookWorld();
    const screen = await mount();
    await selectBeat(screen, 2);
    expect(isDisabled(screen.inspector, 'stb-actions-clear')).toBe(true);
    await selectBeat(screen, 1);

    await press(screen.inspector, 'stb-actions-clear');
    await eventually(screen.inspector, () => expect(find(screen.panel, 'stb-shot')).toBeNull());

    expect(world.ipc.lastArgs('production_storybook_clear')).toEqual({
      projectId: AUDIOBOOK_PROJECT_ID,
      chapterId: CHAPTER_ONE,
      beatNo: 1,
    });
    expect(text(screen.inspector, 'stb-ins-kv')).toContain(
      world.language.translate('storybook.stage.noImage'),
    );
  });
});

describe('StorybookBookInspectorPanel beats', () => {
  it('splits a beat in half and keeps its look for both halves', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    await press(screen.inspector, 'stb-actions-split');
    await eventually(screen.panel, () =>
      expect(text(screen.panel, 'stb-beat-no')).toBe(beatLabel(world, 2, 3)),
    );

    const beats = savedBeats(world);
    expect(beats).toHaveLength(3);
    expect(beats[0]).toMatchObject({ from: 'c1b1', to: 'c1b1', characters: [LIN_ID] });
    expect(beats[1]).toMatchObject({
      from: 'c1b2',
      to: 'c1b2',
      shot: '',
      prompt: '',
      characters: [LIN_ID],
      location: HARBOR_ID,
      variants: { [LIN_ID]: 'lin-base', [HARBOR_ID]: 'harbor-night' },
    });
    expect(beats[2]).toMatchObject({ from: 'c1b3', to: 'c1b4' });
  });

  it('cannot split a beat that covers a single block', async () => {
    worldWith([singleBlockBeats()]);
    const screen = await mount();

    expect(isDisabled(screen.inspector, 'stb-actions-split')).toBe(true);

    await selectBeat(screen, 2);

    expect(isDisabled(screen.inspector, 'stb-actions-split')).toBe(false);
  });

  it('merges a removed beat into the one before it', async () => {
    const world = createStorybookWorld();
    const screen = await mount();
    await selectBeat(screen, 2);

    await press(screen.inspector, 'stb-actions-remove');
    await eventually(screen.panel, () =>
      expect(text(screen.panel, 'stb-beat-no')).toBe(beatLabel(world, 1, 1)),
    );

    expect(savedBeats(world)).toHaveLength(1);
    expect(savedBeats(world)[0]).toMatchObject({ from: 'c1b1', to: 'c1b4' });
  });

  it('merges the first beat into the one after it when it is removed', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    await press(screen.inspector, 'stb-actions-remove');
    await eventually(screen.panel, () =>
      expect(all(screen.panel, 'stb-beat-text')).toHaveLength(1),
    );

    expect(savedBeats(world)[0]).toMatchObject({ from: 'c1b1', to: 'c1b4' });
  });

  it('keeps the last beat of a chapter', async () => {
    worldWith([storybookChapter(1, chapterBlocks(1), [drawnChapter(1).beats[0]])]);
    const screen = await mount();

    expect(isDisabled(screen.inspector, 'stb-actions-remove')).toBe(true);
  });

  it('starts the first beat at the beginning without asking for a block', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    expect(text(screen.inspector, 'stb-edit-start-first')).toBe(
      world.language.translate('storybook.edit.startFirst'),
    );
    expect(find(screen.inspector, 'stb-edit-start')).toBeNull();
  });

  it('moves the start of a later beat to another block', async () => {
    const world = createStorybookWorld();
    const screen = await mount();
    await selectBeat(screen, 2);

    await pick(screen.inspector, 'stb-edit-start', 'c1b2');
    await eventually(screen.panel, () =>
      expect(world.ipc.called('production_storybook_save')).toBe(1),
    );

    expect(savedBeats(world)).toMatchObject([
      { from: 'c1b1', to: 'c1b1' },
      { from: 'c1b2', to: 'c1b4' },
    ]);
    expect(optionValues(screen.inspector, 'stb-edit-start')).toEqual(['c1b2', 'c1b3', 'c1b4']);
  });
});

describe('StorybookBookInspectorPanel editor', () => {
  it('saves the shot and the prompt that were typed', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    await type(screen.inspector, 'stb-edit-shot', 'close-up');
    await commit(screen.inspector, 'stb-edit-shot');
    await type(screen.inspector, 'stb-edit-prompt', 'Lin looks at the sea.');
    await commit(screen.inspector, 'stb-edit-prompt');
    await refresh(screen);

    expect(world.ipc.argsOf('production_storybook_save')).toHaveLength(2);
    expect(savedBeats(world)[0]).toMatchObject({
      shot: 'close-up',
      prompt: 'Lin looks at the sea.',
    });
    expect(text(screen.panel, 'stb-beat-1')).toContain('close-up');
  });

  it('adds a character that is not on the beat yet', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    await pick(screen.inspector, 'stb-edit-cast-add', WEI_ID);
    await refresh(screen);

    expect(savedBeats(world)[0]).toMatchObject({ characters: [LIN_ID, WEI_ID] });
    expect(find(screen.inspector, `stb-edit-cast-${WEI_ID}`)).not.toBeNull();
    expect(optionValues(screen.inspector, 'stb-edit-cast-add')).toEqual([]);
  });

  it('removes a character together with the variant that was chosen for it', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    await press(screen.inspector, `stb-edit-cast-remove-${LIN_ID}`);
    await refresh(screen);

    expect(savedBeats(world)[0]).toMatchObject({
      characters: [],
      variants: { [HARBOR_ID]: 'harbor-night' },
    });
    expect(find(screen.inspector, `stb-edit-cast-${LIN_ID}`)).toBeNull();
  });

  it('chooses the variant of a character', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    await pick(screen.inspector, `stb-edit-cast-variant-${LIN_ID}`, 'lin-coat');
    await refresh(screen);

    expect(savedBeats(world)[0]).toMatchObject({
      variants: { [LIN_ID]: 'lin-coat', [HARBOR_ID]: 'harbor-night' },
    });
  });

  it('does not offer a variant choice for a character with a single look', async () => {
    createStorybookWorld();
    const screen = await mount();

    await pick(screen.inspector, 'stb-edit-cast-add', WEI_ID);
    await refresh(screen);

    const wei = find(screen.inspector, `stb-edit-cast-variant-${WEI_ID}`);
    const lin = find(screen.inspector, `stb-edit-cast-variant-${LIN_ID}`);
    expect(wei?.querySelector('button')?.disabled).toBe(true);
    expect(lin?.querySelector('button')?.disabled).toBe(false);
  });

  it('clears the location and its variant, then sets it again', async () => {
    const world = createStorybookWorld();
    const screen = await mount();
    expect(find(screen.inspector, 'stb-edit-place-look')).not.toBeNull();

    await pick(screen.inspector, 'stb-edit-place', '');
    await refresh(screen);

    expect(savedBeats(world)[0]).toMatchObject({
      location: null,
      variants: { [LIN_ID]: 'lin-base' },
    });
    expect(find(screen.inspector, 'stb-edit-place-look')).toBeNull();

    await pick(screen.inspector, 'stb-edit-place', HARBOR_ID);
    await refresh(screen);

    expect(savedBeats(world)[0]).toMatchObject({ location: HARBOR_ID });
    expect(find(screen.inspector, 'stb-edit-place-look')).not.toBeNull();
  });

  it('chooses the variant of the location', async () => {
    const world = createStorybookWorld();
    const screen = await mount();

    await pick(screen.inspector, 'stb-edit-place-variant', 'harbor-base');
    await refresh(screen);

    expect(savedBeats(world)[0]).toMatchObject({
      variants: { [LIN_ID]: 'lin-base', [HARBOR_ID]: 'harbor-base' },
    });
  });

  it('reports beats that could not be saved and keeps the old ones', async () => {
    const world = createStorybookWorld();
    world.ipc.fail('production_storybook_save', { code: 'io', detail: 'disk full' });
    const screen = await mount();

    await type(screen.inspector, 'stb-edit-shot', 'close-up');
    await commit(screen.inspector, 'stb-edit-shot');
    await refresh(screen);

    expect(lastToast(world.toasts)).toMatchObject({
      message: `${world.language.translate('storybook.toast.saveFailed')} disk full`,
      tone: 'danger',
    });
    expect(text(screen.panel, 'stb-beat-1')).toContain('wide shot');
  });
});
