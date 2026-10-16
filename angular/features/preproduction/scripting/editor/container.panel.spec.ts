import { ComponentFixture, TestBed } from '@angular/core/testing';
import { projectTabId } from '@layout/layout.models';
import { LayoutService } from '@layout/layout.service';
import { TabsService } from '@layout/tabs.service';
import { AssistantContextService } from '@services/assistant-context.service';
import { projectScope } from '@services/models/assistant.models';
import { newScript, ScriptBlock, ScriptUnit } from '@services/models/scripting.models';
import { describe, expect, it } from 'vitest';

import { all, commit, eventually, find, flush, pick, press, text } from '../../../../testing/dom';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { editText, pressKey } from '../../../../testing/scripting-fixtures';
import { AUDIOBOOK_PROJECT_ID, BLANK_PROJECT_ID } from '../../../../testing/scripting-fixtures';
import { FILM_NOVEL_PROJECT_ID, FILM_PROJECT_ID } from '../../../../testing/scripting-fixtures';
import { audiobookScript, castMember, chapterIdOf } from '../../../../testing/scripting-fixtures';
import { chapterUnitWith, filmScript, metaUnit } from '../../../../testing/scripting-fixtures';
import { createScriptingWorld, scriptBlock } from '../../../../testing/scripting-fixtures';
import { ScriptingWorld } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { ScriptingDialogsService } from '../scripting.dialogs.service';
import { ScriptingEditorPanel } from './container.panel';

const CHAPTER_ONE = chapterIdOf(1);

function lines(): ScriptBlock[] {
  return [
    scriptBlock('B1', 'heading', 'Chapter one.'),
    scriptBlock('B2', 'narration', 'The rain stopped.'),
    scriptBlock('B3', 'narration', 'Lin looked up.'),
  ];
}

function writtenScript() {
  return audiobookScript([chapterUnitWith(1, lines())], 3);
}

async function mount(
  projectId = AUDIOBOOK_PROJECT_ID,
): Promise<ComponentFixture<ScriptingEditorPanel>> {
  await enterWorkspace();
  const panel = TestBed.createComponent(ScriptingEditorPanel);
  panel.componentRef.setInput('projectId', projectId);
  await flush(panel);
  await eventually(panel, () => expect(find(panel, 'sc-root')).not.toBeNull());
  return panel;
}

async function chooseMenu(panel: ComponentFixture<ScriptingEditorPanel>, label: string) {
  const item = all(panel, 'scripting-menu-item').find((row) => row.textContent?.includes(label));
  if (!item) {
    throw new Error(`no menu item ${label}`);
  }
  item.click();
  await flush(panel);
}

function savedUnit(world: ScriptingWorld): ScriptUnit {
  return world.ipc.lastArgs('preproduction_scripting_unit_save')?.['unit'] as ScriptUnit;
}

function savedCount(world: ScriptingWorld): number {
  return world.ipc.called('preproduction_scripting_unit_save');
}

function savedTypes(world: ScriptingWorld): string[] {
  return (savedUnit(world).blocks ?? []).map((block) => block.type);
}

function savedTexts(world: ScriptingWorld): string[] {
  return (savedUnit(world).blocks ?? []).map((block) => block.text);
}

async function untilSaved(
  panel: ComponentFixture<ScriptingEditorPanel>,
  world: ScriptingWorld,
  count: number,
): Promise<void> {
  await eventually(panel, () => expect(savedCount(world)).toBe(count));
}

describe('ScriptingEditorPanel', () => {
  it('asks a blank project to pick a preset first', async () => {
    const world = createScriptingWorld({ script: newScript('audiobook', { choose: true }) });
    const panel = await mount(BLANK_PROJECT_ID);

    expect(find(panel, 'sc-pick')).not.toBeNull();
    expect(find(panel, 'sc-preset-badge')).toBeNull();
    expect(find(panel, 'sc-add-btn')).toBeNull();

    await press(panel, 'sc-pick-film');

    await eventually(panel, () => expect(find(panel, 'scripting-empty-root')).not.toBeNull());
    expect(find(panel, 'sc-pick')).toBeNull();
    expect(text(panel, 'sc-preset-badge')).toBe(
      world.language.translate('scripting.preset.film.short'),
    );
    expect(world.ipc.lastArgs('preproduction_scripting_save')).toMatchObject({
      projectId: BLANK_PROJECT_ID,
      script: { choose: false, cfg: { preset: 'film' } },
    });
    expect(world.scripting.script?.units).toHaveLength(1);
  });

  it('lists every chapter of the novel as a unit of an audiobook', async () => {
    createScriptingWorld();
    const panel = await mount();

    for (const seq of [1, 2, 3]) {
      expect(text(panel, `sc-unit-${chapterIdOf(seq)}`)).toContain(`Chapter ${seq}`);
    }
    expect(find(panel, 'sc-unit-add-btn')).toBeNull();
    expect(find(panel, 'sc-ban-kb')).toBeNull();
  });

  it('shows what is on offer for an unwritten chapter', async () => {
    const world = createScriptingWorld();
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'scripting-empty-source')).not.toBeNull());
    expect(find(panel, 'sc-empty-ai-btn')).not.toBeNull();
    expect(find(panel, 'sc-empty-default-btn')).not.toBeNull();
    expect(find(panel, 'sc-empty-start-btn')).not.toBeNull();
    expect(text(panel, 'scripting-empty-head')).toContain(
      world.language.translate('scripting.editor.empty.default.lead'),
    );
    expect(find(panel, 'sc-add-btn')).toBeNull();
  });

  it('offers only a rewrite for a chapter that has a summary but no blocks', async () => {
    createScriptingWorld({ script: audiobookScript([metaUnit(1, 24, 1500)]) });
    const panel = await mount();

    await eventually(panel, () => expect(find(panel, 'sc-empty-start-btn')).not.toBeNull());
    expect(find(panel, 'sc-empty-default-btn')).toBeNull();
    expect(find(panel, 'sc-empty-ai-btn')).not.toBeNull();
  });

  it('offers an AI draft or a blank start for a film episode', async () => {
    createScriptingWorld({ script: filmScript() });
    const panel = await mount(FILM_PROJECT_ID);

    expect(find(panel, 'sc-empty-ai-btn')).not.toBeNull();
    expect(find(panel, 'sc-empty-start-btn')).not.toBeNull();
    expect(find(panel, 'sc-empty-default-btn')).toBeNull();
    expect(find(panel, 'scripting-empty-source')).toBeNull();
  });

  it('offers only the AI draft and a blank start for a storybook', async () => {
    createScriptingWorld({ script: newScript('audiobook', { choose: true }) });
    const panel = await mount(BLANK_PROJECT_ID);

    await press(panel, 'sc-pick-storybook');

    await eventually(panel, () => expect(find(panel, 'sc-empty-start-btn')).not.toBeNull());
    expect(find(panel, 'sc-empty-ai-btn')).not.toBeNull();
    expect(find(panel, 'sc-empty-default-btn')).toBeNull();
  });

  it('hands the chapter to the assistant when asking AI to write it', async () => {
    const world = createScriptingWorld();
    const panel = await mount();

    await press(panel, 'sc-empty-ai-btn');

    const layout = TestBed.inject(LayoutService);
    expect(layout.rightTab()).toBe('assistant');
    expect(layout.inspectorOpen()).toBe(true);
    expect(TestBed.inject(AssistantContextService).startRequest()).toMatchObject({
      scope: projectScope(AUDIOBOOK_PROJECT_ID),
      draft: world.language.translate('scripting.editor.ai.prompt', { chapter: 1 }),
    });
  });

  it('starts an empty draft in the assistant for a film episode', async () => {
    createScriptingWorld({ script: filmScript() });
    const panel = await mount(FILM_PROJECT_ID);

    await press(panel, 'sc-empty-ai-btn');

    expect(TestBed.inject(AssistantContextService).startRequest()).toMatchObject({
      scope: projectScope(FILM_PROJECT_ID),
      draft: '',
    });
  });

  it('requests the default narration through the default dialog', async () => {
    createScriptingWorld();
    const panel = await mount();

    await press(panel, 'sc-empty-default-btn');

    expect(TestBed.inject(ScriptingDialogsService).request()).toEqual({
      kind: 'default',
      projectId: AUDIOBOOK_PROJECT_ID,
    });
  });

  it('starts writing with a heading and gives saved blocks their server ids', async () => {
    const world = createScriptingWorld();
    const panel = await mount();

    await press(panel, 'sc-empty-start-btn');

    await untilSaved(panel, world, 1);
    expect(savedUnit(world)).toMatchObject({ chapterId: CHAPTER_ONE });
    expect(savedTypes(world)).toEqual(['heading']);
    await eventually(panel, () => expect(find(panel, 'sc-blk-B100')).not.toBeNull());
    expect(find(panel, 'sc-blk-B1')).toBeNull();
    expect(find(panel, 'sc-add-btn')).not.toBeNull();
    expect(world.scripting.blocksOf(CHAPTER_ONE).map((block) => block.id)).toEqual(['B100']);
  });

  it('saves the text typed into a block', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();

    await editText(panel, 'sc-text-B2', 'The rain kept falling.');

    await untilSaved(panel, world, 1);
    expect(savedTexts(world)).toEqual(['Chapter one.', 'The rain kept falling.', 'Lin looked up.']);
    expect(world.scripting.blocksOf(CHAPTER_ONE)[1].text).toBe('The rain kept falling.');
  });

  it('adds the chosen block type after the selected block', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();
    find(panel, 'sc-text-B2')?.dispatchEvent(new Event('focusin', { bubbles: true }));
    await flush(panel);

    await pick(panel, 'sc-add-btn', 'pause');

    await untilSaved(panel, world, 1);
    expect(savedTypes(world)).toEqual(['heading', 'narration', 'pause', 'narration']);
  });

  it('changes the type of a block from its type menu', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();

    await press(panel, 'sc-type-btn-B3');
    await chooseMenu(panel, world.language.translate('scripting.type.note'));

    await untilSaved(panel, world, 1);
    expect(savedTypes(world)).toEqual(['heading', 'narration', 'note']);
  });

  it('moves a block up and down from its tools menu', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();

    await press(panel, 'sc-more-B3');
    await chooseMenu(panel, world.language.translate('scripting.editor.block.up'));
    await untilSaved(panel, world, 1);
    expect(savedTexts(world)).toEqual(['Chapter one.', 'Lin looked up.', 'The rain stopped.']);

    await press(panel, 'sc-more-B3');
    await chooseMenu(panel, world.language.translate('scripting.editor.block.down'));
    await untilSaved(panel, world, 2);
    expect(savedTexts(world)).toEqual(['Chapter one.', 'The rain stopped.', 'Lin looked up.']);
  });

  it('keeps the first block from moving up and the last from moving down', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();

    await press(panel, 'sc-more-B1');
    const up = all(panel, 'scripting-menu-item').find((row) =>
      row.textContent?.includes(world.language.translate('scripting.editor.block.up')),
    );
    expect((up as HTMLButtonElement).disabled).toBe(true);

    await press(panel, 'sc-more-B3');
    const down = all(panel, 'scripting-menu-item').find((row) =>
      row.textContent?.includes(world.language.translate('scripting.editor.block.down')),
    );
    expect((down as HTMLButtonElement).disabled).toBe(true);
    expect(savedCount(world)).toBe(0);
  });

  it('removes a block from its tools menu', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();

    await press(panel, 'sc-more-B2');
    await chooseMenu(panel, world.language.translate('common.delete'));

    await untilSaved(panel, world, 1);
    expect(savedTexts(world)).toEqual(['Chapter one.', 'Lin looked up.']);
    await eventually(panel, () => expect(find(panel, 'sc-blk-B2')).toBeNull());
  });

  it('inserts a block above from the tools menu', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();

    await press(panel, 'sc-more-B2');
    await chooseMenu(panel, world.language.translate('scripting.editor.block.insertAbove'));

    await untilSaved(panel, world, 1);
    expect(savedTypes(world)).toEqual(['heading', 'narration', 'narration', 'narration']);
    expect(savedTexts(world)).toEqual(['Chapter one.', '', 'The rain stopped.', 'Lin looked up.']);
  });

  it('continues with a new block when Enter is pressed in a block', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();

    await pressKey(panel, 'sc-text-B1', 'Enter');

    await untilSaved(panel, world, 1);
    expect(savedTypes(world)).toEqual(['heading', 'narration', 'narration', 'narration']);
    expect(savedTexts(world)[1]).toBe('');
  });

  it('cycles the type of a block with Tab and Shift+Tab', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();

    await pressKey(panel, 'sc-text-B3', 'Tab');
    await untilSaved(panel, world, 1);
    expect(savedTypes(world)).toEqual(['heading', 'narration', 'dialogue']);

    await pressKey(panel, 'sc-text-B3', 'Tab', { shiftKey: true });
    await untilSaved(panel, world, 2);
    expect(savedTypes(world)).toEqual(['heading', 'narration', 'narration']);
  });

  it('removes an empty block with Backspace but keeps one that has text', async () => {
    const world = createScriptingWorld({
      script: audiobookScript([
        chapterUnitWith(1, [scriptBlock('B1', 'heading', 'Title'), scriptBlock('B2', 'narration')]),
      ]),
    });
    const panel = await mount();

    await pressKey(panel, 'sc-text-B1', 'Backspace');
    expect(savedCount(world)).toBe(0);

    await pressKey(panel, 'sc-text-B2', 'Backspace');
    await untilSaved(panel, world, 1);
    expect(savedTexts(world)).toEqual(['Title']);
  });

  it('changes the length of a pause and caps it at thirty seconds', async () => {
    const world = createScriptingWorld({
      script: audiobookScript([chapterUnitWith(1, [scriptBlock('B1', 'pause', '', { ms: 800 })])]),
    });
    const panel = await mount();
    const field = () => find(panel, 'sc-pause-input-B1') as HTMLInputElement;
    expect(field().value).toBe('0.8');

    field().value = '1.5';
    await commit(panel, 'sc-pause-input-B1');
    await untilSaved(panel, world, 1);
    expect(savedUnit(world).blocks?.[0].ms).toBe(1500);

    field().value = '99';
    await commit(panel, 'sc-pause-input-B1');
    await untilSaved(panel, world, 2);
    expect(savedUnit(world).blocks?.[0].ms).toBe(30_000);
    expect(field().value).toBe('30.0');
  });

  it('assigns a dialogue line to a member of the cast', async () => {
    const script = audiobookScript([
      chapterUnitWith(1, [scriptBlock('B1', 'dialogue', 'Hello there.')]),
    ]);
    script.cast = [castMember('spk1', 'Lin', 0)];
    const world = createScriptingWorld({ script });
    const panel = await mount();

    await press(panel, 'sc-who-btn-B1');
    await chooseMenu(panel, 'Lin');

    await untilSaved(panel, world, 1);
    expect(savedUnit(world).blocks?.[0].who).toBe('spk1');
    expect(text(panel, 'sc-who-btn-B1')).toContain('Lin');
  });

  it('reloads the script when another writer changed the chapter first', async () => {
    const world = createScriptingWorld({ script: writtenScript() });
    const panel = await mount();
    const loads = world.ipc.called('preproduction_scripting_get');
    world.scripting.externalEdit(CHAPTER_ONE, [
      scriptBlock('B1', 'heading', 'Chapter one.'),
      scriptBlock('B9', 'narration', 'Written elsewhere.'),
    ]);

    await editText(panel, 'sc-text-B2', 'My late edit.');

    await eventually(panel, () => expect(find(panel, 'sc-text-B9')).not.toBeNull());
    expect(text(panel, 'sc-text-B9')).toBe('Written elsewhere.');
    expect(find(panel, 'sc-text-B2')).toBeNull();
    expect(world.ipc.called('preproduction_scripting_get')).toBe(loads + 1);
    expect(world.scripting.blocksOf(CHAPTER_ONE).map((block) => block.text)).toEqual([
      'Chapter one.',
      'Written elsewhere.',
    ]);
  });

  it('switches to another chapter from the rail', async () => {
    createScriptingWorld({
      script: audiobookScript([chapterUnitWith(1, lines()), chapterUnitWith(2, null)]),
    });
    const panel = await mount();
    expect(find(panel, 'sc-text-B2')).not.toBeNull();

    await press(panel, `sc-unit-${chapterIdOf(2)}`);

    expect(find(panel, 'sc-text-B2')).toBeNull();
    expect(find(panel, 'sc-empty-start-btn')).not.toBeNull();
    expect(find(panel, 'sc-add-btn')).toBeNull();
  });

  it('adds an episode to a film and announces it', async () => {
    const world = createScriptingWorld({ script: filmScript() });
    const panel = await mount(FILM_PROJECT_ID);

    await press(panel, 'sc-unit-add-btn');

    await eventually(panel, () => expect(find(panel, 'sc-unit-U02')).not.toBeNull());
    expect(world.ipc.lastArgs('preproduction_scripting_save')).toMatchObject({
      projectId: FILM_PROJECT_ID,
      script: { units: [{ id: 'U01' }, { id: 'U02' }] },
    });
    expect(world.scripting.script?.units.map((unit) => unit.id)).toEqual(['U01', 'U02']);
    expect(lastToast(world.toasts)?.tone).toBe('info');
    expect(lastToast(world.toasts)?.message).toContain('2');
  });

  it('warns when the chapters of an episode were never analysed', async () => {
    const world = createScriptingWorld({ script: filmScript(null, 0, { chs: [3, 3] }) });
    const panel = await mount(FILM_NOVEL_PROJECT_ID);

    expect(text(panel, 'sc-ban-kb')).toContain(
      world.language.translate('scripting.editor.ban.missingKb', { chapters: '3' }),
    );

    await press(panel, 'sc-open-kb-btn');

    expect(TestBed.inject(TabsService).activeId()).toBe('knowledge:1');
  });

  it('explains that an episode without a novel has no knowledge base', async () => {
    const world = createScriptingWorld({ script: filmScript() });
    const panel = await mount(FILM_PROJECT_ID);

    expect(text(panel, 'sc-ban-kb')).toBe(world.language.translate('scripting.editor.ban.noNovel'));
    expect(find(panel, 'sc-open-kb-btn')).toBeNull();
  });

  it('goes back to the project from the toolbar', async () => {
    createScriptingWorld();
    const panel = await mount();

    await press(panel, 'sc-back-btn');

    expect(TestBed.inject(TabsService).activeId()).toBe(projectTabId(AUDIOBOOK_PROJECT_ID));
  });
});
