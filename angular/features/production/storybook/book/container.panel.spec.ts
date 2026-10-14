import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TabsService } from '@layout/tabs.service';
import { Storybook } from '@services/models/storybook.models';
import { ProjectContextService } from '@services/project-context.service';
import { durationText } from '@shared/utils/format';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { all, eventually, find, flush, isDisabled, press, text } from '../../../../testing/dom';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { chapterIdOf } from '../../../../testing/scripting-fixtures';
import { FakeHtmlAudio, FIRST_IMAGE } from '../../../../testing/storybook-fixtures';
import { bareChapter, createStorybookWorld } from '../../../../testing/storybook-fixtures';
import { defaultBook } from '../../../../testing/storybook-fixtures';
import { drawnChapter, emptyBook } from '../../../../testing/storybook-fixtures';
import { NARRATION_URL, silentChapter } from '../../../../testing/storybook-fixtures';
import { AUDIOBOOK_PROJECT_ID, StorybookWorld } from '../../../../testing/storybook-fixtures';
import { StorybookBookPanel } from './container.panel';

const PROJECT_NAME = 'Alpha Audiobook';

async function mount(world: StorybookWorld): Promise<ComponentFixture<StorybookBookPanel>> {
  await enterWorkspace();
  const panel = TestBed.createComponent(StorybookBookPanel);
  panel.componentRef.setInput('projectId', AUDIOBOOK_PROJECT_ID);
  await flush(panel);
  await eventually(panel, () => expect(find(panel, 'stb-root')).not.toBeNull());
  expect(world.ipc.called('production_storybook_get')).toBeGreaterThan(0);
  return panel;
}

function worldWith(book: Storybook): StorybookWorld {
  return createStorybookWorld({ book });
}

async function play(panel: ComponentFixture<StorybookBookPanel>): Promise<FakeHtmlAudio> {
  await press(panel, 'stb-play-btn');
  await eventually(panel, () => expect(FakeHtmlAudio.latest()).toBeDefined());
  return FakeHtmlAudio.latest() as FakeHtmlAudio;
}

async function tick(
  panel: ComponentFixture<StorybookBookPanel>,
  audio: FakeHtmlAudio,
  ms: number,
): Promise<void> {
  audio.currentTime = ms / 1000;
  audio.emit('timeupdate');
  await flush(panel);
}

function beatLabel(world: StorybookWorld, no: number, total: number): string {
  return world.language.translate('storybook.stage.beat', { no, total });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('StorybookBookPanel', () => {
  it('asks for a script before anything else when there are no chapters', async () => {
    const world = worldWith(emptyBook());
    const panel = await mount(world);

    expect(text(panel, 'stb-empty')).toContain(
      world.language.translate('storybook.empty.chapters.title'),
    );
    expect(find(panel, 'stb-empty-create-btn')).toBeNull();
    expect(find(panel, 'stb-units')).toBeNull();
  });

  it('shows the chapter bar, stats and the template of the project', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);

    expect(text(panel, 'stb-bar-stats')).toBe(
      world.language.translate('storybook.bar.stats', { beats: 2, drawn: 1 }),
    );
    expect(text(panel, 'stb-template-badge')).toBe(
      world.language.translate('project.template.audiobook'),
    );
    expect(find(panel, 'stb-empty')).toBeNull();
  });

  it('opens the first chapter that already has beats', async () => {
    const book = { ...defaultBook(), chapters: [bareChapter(1), drawnChapter(2)] };
    const world = worldWith(book);
    const panel = await mount(world);

    expect(all(panel, 'stb-unit-' + chapterIdOf(2))).toHaveLength(1);
    expect(text(panel, 'stb-beat-no')).toContain('1');
    expect(all(panel, 'stb-beat-thumb')).toHaveLength(2);
    expect(find(panel, 'stb-stage')).not.toBeNull();
  });

  it('lists every beat with the text of its script blocks', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);

    expect(all(panel, 'stb-beat-text').map((node) => node.textContent?.trim())).toEqual([
      'Chapter 1 line 1. Chapter 1 line 2.',
      'Chapter 1 line 3. Chapter 1 line 4.',
    ]);
    expect(text(panel, 'stb-beat-1')).toContain('wide shot');
    expect(text(panel, 'stb-beat-1')).toContain(durationText(0));
    expect(text(panel, 'stb-beat-2')).toContain(durationText(4000));
  });

  it('shows the picture of the focused beat and a placeholder when it is missing', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);

    const shot = find(panel, 'stb-shot') as HTMLImageElement;
    expect(shot.getAttribute('src')).toBe(`dreamy-storybook://${FIRST_IMAGE}`);
    expect(find(panel, 'stb-missing')).toBeNull();

    await press(panel, 'stb-beat-2');

    expect(find(panel, 'stb-shot')).toBeNull();
    expect(text(panel, 'stb-missing')).toBe(world.language.translate('storybook.stage.noImage'));
  });

  it('selects a beat from the strip, the keyboard and the timeline', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);
    const second = find(panel, 'stb-beat-2') as HTMLElement;

    second.click();
    await flush(panel);
    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 2, 2));

    await press(panel, 'stb-tick-1');
    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 1, 2));

    second.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush(panel);
    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 2, 2));

    (find(panel, 'stb-beat-1') as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true }),
    );
    await flush(panel);
    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 1, 2));
  });

  it('steps between beats and stops at both ends', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);

    expect(isDisabled(panel, 'stb-prev-btn')).toBe(true);
    expect(isDisabled(panel, 'stb-next-btn')).toBe(false);

    await press(panel, 'stb-next-btn');

    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 2, 2));
    expect(isDisabled(panel, 'stb-next-btn')).toBe(true);
    expect(isDisabled(panel, 'stb-prev-btn')).toBe(false);

    await press(panel, 'stb-prev-btn');

    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 1, 2));
  });

  it('marks each chapter in the rail by how many pictures it has', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);

    expect(text(panel, 'stb-unit-' + chapterIdOf(1))).toContain(
      world.language.translate('storybook.rail.meta', { drawn: 1, total: 2, time: '0:08' }),
    );
    expect(text(panel, 'stb-unit-' + chapterIdOf(2))).toContain(
      world.language.translate('storybook.rail.none'),
    );
    expect(all(panel, 'stb-rail-mark')).toHaveLength(1);
  });

  it('marks a chapter with every picture as done', async () => {
    const chapter = drawnChapter(1);
    chapter.beats.forEach((beat) => (beat.image = FIRST_IMAGE));
    const world = worldWith({ ...defaultBook(), chapters: [chapter] });
    const panel = await mount(world);

    const mark = find(panel, 'stb-rail-mark') as HTMLElement;
    expect(mark.getAttribute('title')).toBe(world.language.translate('storybook.chapter.done'));
  });

  it('switches chapter from the rail and resets the focused beat', async () => {
    const book = { ...defaultBook(), chapters: [drawnChapter(1), drawnChapter(2)] };
    const world = worldWith(book);
    const panel = await mount(world);
    await press(panel, 'stb-beat-2');

    await press(panel, 'stb-unit-' + chapterIdOf(2));

    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 1, 2));
    expect(text(panel, 'stb-beat-1')).toContain('wide shot');
    expect(text(panel, 'stb-beat-text')).toContain('Chapter 2 line 1.');
  });

  it('offers to create the first beat of a chapter that has audio', async () => {
    const world = worldWith({ ...defaultBook(), chapters: [bareChapter(1)] });
    const panel = await mount(world);

    expect(text(panel, 'stb-empty')).toContain(
      world.language.translate('storybook.empty.beats.title'),
    );
    await press(panel, 'stb-empty-create-btn');

    expect(world.ipc.lastArgs('production_storybook_save')).toEqual({
      request: {
        projectId: AUDIOBOOK_PROJECT_ID,
        chapterId: chapterIdOf(1),
        beats: [
          {
            from: 'c1b1',
            to: 'c1b4',
            shot: '',
            characters: [],
            location: null,
            variants: {},
            prompt: '',
          },
        ],
      },
    });
    await eventually(panel, () => expect(find(panel, 'stb-stage')).not.toBeNull());
    expect(find(panel, 'stb-empty')).toBeNull();
    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 1, 1));
  });

  it('cannot create a beat for a chapter without audio', async () => {
    const world = worldWith({ ...defaultBook(), chapters: [silentChapter(1)] });
    const panel = await mount(world);

    expect(find(panel, 'stb-empty')).not.toBeNull();
    expect(find(panel, 'stb-empty-create-btn')).toBeNull();
  });

  it('opens the pipelines from the empty state', async () => {
    const world = worldWith({ ...defaultBook(), chapters: [bareChapter(1)] });
    const panel = await mount(world);
    const tabs = TestBed.inject(TabsService);

    await press(panel, 'stb-empty-pipelines-btn');

    expect(tabs.isActive('pipelines')).toBe(true);
  });

  it('goes back to the project from the toolbar', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);
    const tabs = TestBed.inject(TabsService);
    const projects = TestBed.inject(ProjectContextService);

    await press(panel, 'stb-back-btn');

    expect(projects.selectedId()).toBe(AUDIOBOOK_PROJECT_ID);
    expect(tabs.tabs().some((tab) => tab.title === PROJECT_NAME)).toBe(true);
  });

  it('reloads the book and keeps the button blocked while it loads', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);
    const before = world.ipc.called('production_storybook_get');
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    world.ipc.on('production_storybook_get', async () => {
      await gate;
      return world.storybook.book;
    });

    await press(panel, 'stb-reload-btn');

    expect(world.ipc.called('production_storybook_get')).toBe(before + 1);
    expect(isDisabled(panel, 'stb-reload-btn')).toBe(true);
    release();
    await eventually(panel, () => expect(isDisabled(panel, 'stb-reload-btn')).toBe(false));
  });

  it('renders nothing when the book cannot be loaded', async () => {
    const world = createStorybookWorld();
    world.ipc.fail('production_storybook_get', { code: 'io', detail: 'disk offline' });
    await enterWorkspace();
    const panel = TestBed.createComponent(StorybookBookPanel);
    panel.componentRef.setInput('projectId', AUDIOBOOK_PROJECT_ID);

    await flush(panel);

    expect(world.ipc.called('production_storybook_get')).toBeGreaterThan(0);
    expect(find(panel, 'stb-root')).toBeNull();
  });
});

describe('StorybookBookPanel playback', () => {
  it('prepares the narration of the chapter and starts playing from the focused beat', async () => {
    const world = createStorybookWorld();
    const gate = world.media.hold();
    const panel = await mount(world);
    await press(panel, 'stb-beat-2');

    await press(panel, 'stb-play-btn');

    expect(find(panel, 'stb-loading')).not.toBeNull();
    expect(isDisabled(panel, 'stb-play-btn')).toBe(true);
    gate.resolve();
    await eventually(panel, () => expect(FakeHtmlAudio.latest()).toBeDefined());
    const audio = FakeHtmlAudio.latest() as FakeHtmlAudio;
    expect(audio.src).toBe(NARRATION_URL);
    expect(audio.currentTime).toBe(4);
    expect(audio.paused).toBe(false);
    expect(find(panel, 'stb-loading')).toBeNull();
    expect(world.ipc.lastArgs('postproduction_exporter_media_prepare')).toEqual({
      projectId: AUDIOBOOK_PROJECT_ID,
      mediaId: `ab:${AUDIOBOOK_PROJECT_ID}:${chapterIdOf(1)}`,
    });
  });

  it('follows the audio position through the clock and the beats', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);
    const audio = await play(panel);

    await tick(panel, audio, 3200);
    expect(text(panel, 'stb-clock')).toBe('0:03 / 0:08');
    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 1, 2));

    audio.duration = 10;
    audio.emit('loadedmetadata');
    await tick(panel, audio, 4500);

    expect(text(panel, 'stb-clock')).toBe('0:05 / 0:10');
    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 2, 2));
  });

  it('pauses and resumes the same audio from the play button', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);
    const audio = await play(panel);
    const created = world.media.created;

    await press(panel, 'stb-play-btn');
    expect(audio.paused).toBe(true);

    await press(panel, 'stb-play-btn');
    expect(audio.paused).toBe(false);
    expect(world.media.created).toBe(created);
  });

  it('jumps the audio to a beat that is selected while it plays', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);
    const audio = await play(panel);

    await press(panel, 'stb-tick-2');

    expect(audio.currentTime).toBe(4);
    expect(text(panel, 'stb-beat-no')).toBe(beatLabel(world, 2, 2));
  });

  it('stops at the end of the narration', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);
    const audio = await play(panel);
    audio.duration = 8;
    audio.emit('loadedmetadata');

    audio.emit('ended');
    await flush(panel);

    expect(text(panel, 'stb-clock')).toBe('0:08 / 0:08');
    expect(find(panel, 'stb-failed')).toBeNull();
  });

  it('reports a chapter whose audio cannot be prepared', async () => {
    const world = createStorybookWorld();
    world.media.url = null;
    const panel = await mount(world);

    await press(panel, 'stb-play-btn');
    await eventually(panel, () => expect(find(panel, 'stb-failed')).not.toBeNull());

    expect(text(panel, 'stb-failed')).toBe(world.language.translate('storybook.stage.failed'));
    expect(world.media.created).toBe(0);
  });

  it('reports a failure raised by the audio element', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);
    const audio = await play(panel);

    audio.emit('error');
    await flush(panel);

    expect(find(panel, 'stb-failed')).not.toBeNull();
    expect(audio.listening('timeupdate')).toBe(0);
  });

  it('ignores the narration of a chapter that was left while it loaded', async () => {
    const book = { ...defaultBook(), chapters: [drawnChapter(1), drawnChapter(2)] };
    const world = worldWith(book);
    const gate = world.media.hold();
    const panel = await mount(world);
    await press(panel, 'stb-play-btn');

    await press(panel, 'stb-unit-' + chapterIdOf(2));
    gate.resolve();
    await flush(panel);

    expect(world.media.created).toBe(0);
    expect(find(panel, 'stb-loading')).toBeNull();
  });

  it('stops the audio when the panel is closed', async () => {
    const world = createStorybookWorld();
    const panel = await mount(world);
    const audio = await play(panel);

    panel.destroy();

    expect(audio.paused).toBe(true);
    expect(audio.listening('timeupdate')).toBe(0);
  });
});
