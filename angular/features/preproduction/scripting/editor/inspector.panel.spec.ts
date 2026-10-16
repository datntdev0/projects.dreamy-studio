import { ComponentFixture, TestBed } from '@angular/core/testing';
import { newScript, Script } from '@services/models/scripting.models';
import { describe, expect, it } from 'vitest';

import { commit, eventually, find, flush, isDisabled, press } from '../../../../testing/dom';
import { text, type } from '../../../../testing/dom';
import { enterWorkspace } from '../../../../testing/novel-fixtures';
import { AUDIOBOOK_PROJECT_ID, BLANK_PROJECT_ID } from '../../../../testing/scripting-fixtures';
import {
  audiobookScript,
  castMember,
  chapterUnitWith,
} from '../../../../testing/scripting-fixtures';
import { createScriptingWorld, filmScript } from '../../../../testing/scripting-fixtures';
import { FILM_PROJECT_ID, pressKey } from '../../../../testing/scripting-fixtures';
import { scriptBlock, ScriptingWorld } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { ScriptingEditorPanel } from './container.panel';
import { ScriptingEditorInspectorPanel } from './inspector.panel';

interface Screen {
  editor: ComponentFixture<ScriptingEditorPanel>;
  panel: ComponentFixture<ScriptingEditorInspectorPanel>;
}

function castedScript(): Script {
  const script = audiobookScript([
    chapterUnitWith(1, [scriptBlock('B1', 'dialogue', 'Hello there.', { who: 'spk1' })]),
  ]);
  script.cast = [castMember('spk1', 'Lin', 0), castMember('spk2', 'Wei', 1)];
  return script;
}

async function mount(projectId = AUDIOBOOK_PROJECT_ID): Promise<Screen> {
  await enterWorkspace();
  const editor = TestBed.createComponent(ScriptingEditorPanel);
  editor.componentRef.setInput('projectId', projectId);
  const panel = TestBed.createComponent(ScriptingEditorInspectorPanel);
  panel.componentRef.setInput('projectId', projectId);
  await flush(editor);
  await flush(panel);
  await eventually(editor, () => expect(find(editor, 'sc-root')).not.toBeNull());
  await flush(panel);
  return { editor, panel };
}

function castSaves(world: ScriptingWorld, command: string): unknown[] {
  return world.ipc.argsOf(`preproduction_scripting_cast_${command}`);
}

function nameOf(screen: Screen, id: string): string {
  return (find(screen.panel, `sc-cast-name-${id}`) as HTMLInputElement).value;
}

async function addCast(screen: Screen, name: string): Promise<void> {
  await type(screen.panel, 'sc-cast-new-input', name);
  await press(screen.panel, 'sc-cast-add-btn');
}

describe('ScriptingEditorInspectorPanel', () => {
  it('lists the narrator of an audiobook as a fixed row', async () => {
    const world = createScriptingWorld();
    const screen = await mount();

    expect(nameOf(screen, 'narr')).toBe(world.language.translate('scripting.editor.narrator'));
    expect((find(screen.panel, 'sc-cast-name-narr') as HTMLInputElement).disabled).toBe(true);
    expect(isDisabled(screen.panel, 'sc-cast-del-narr')).toBe(true);
    expect(find(screen.panel, 'scripting-inspector-cast-narrator')).not.toBeNull();
    expect(find(screen.panel, 'sc-ins-unit')).toBeNull();
  });

  it('shows nothing before a preset is chosen', async () => {
    createScriptingWorld({ script: newScript('audiobook', { choose: true }) });
    const screen = await mount(BLANK_PROJECT_ID);

    expect(find(screen.panel, 'sc-ins-cast')).toBeNull();
    expect(find(screen.panel, 'sc-ins-unit')).toBeNull();
  });

  it('adds a character to the cast and clears the field', async () => {
    const world = createScriptingWorld();
    const screen = await mount();

    await addCast(screen, '  Lin ');

    await eventually(screen.panel, () => expect(find(screen.panel, 'sc-cast-spk1')).not.toBeNull());
    expect(castSaves(world, 'add')).toEqual([{ projectId: AUDIOBOOK_PROJECT_ID, name: 'Lin' }]);
    expect(nameOf(screen, 'spk1')).toBe('Lin');
    expect((find(screen.panel, 'sc-cast-new-input') as HTMLInputElement).value).toBe('');
  });

  it('adds a character when Enter is pressed in the field', async () => {
    const world = createScriptingWorld();
    const screen = await mount();

    await type(screen.panel, 'sc-cast-new-input', 'Wei');
    await pressKey(screen.panel, 'sc-cast-new-input', 'Enter');

    await eventually(screen.panel, () => expect(find(screen.panel, 'sc-cast-spk1')).not.toBeNull());
    expect(castSaves(world, 'add')).toHaveLength(1);
  });

  it('refuses a blank name and a name already in the cast', async () => {
    const world = createScriptingWorld({ script: castedScript() });
    const screen = await mount();

    await addCast(screen, '   ');
    expect(castSaves(world, 'add')).toHaveLength(0);

    await addCast(screen, 'lin');
    expect(castSaves(world, 'add')).toHaveLength(0);
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('common.characterDuplicate'),
      tone: 'warning',
    });
    expect((find(screen.panel, 'sc-cast-new-input') as HTMLInputElement).value).toBe('lin');
  });

  it('renames a character', async () => {
    const world = createScriptingWorld({ script: castedScript() });
    const screen = await mount();

    await type(screen.panel, 'sc-cast-name-spk1', 'Lina');
    await commit(screen.panel, 'sc-cast-name-spk1');

    expect(castSaves(world, 'rename')).toEqual([
      { projectId: AUDIOBOOK_PROJECT_ID, id: 'spk1', name: 'Lina' },
    ]);
    await eventually(screen.panel, () => expect(world.scripting.script?.cast[0].name).toBe('Lina'));
    expect(nameOf(screen, 'spk1')).toBe('Lina');
  });

  it('keeps the old name when the new one is blank or taken', async () => {
    const world = createScriptingWorld({ script: castedScript() });
    const screen = await mount();

    await type(screen.panel, 'sc-cast-name-spk1', '  ');
    await commit(screen.panel, 'sc-cast-name-spk1');
    expect(nameOf(screen, 'spk1')).toBe('Lin');

    await type(screen.panel, 'sc-cast-name-spk1', 'WEI');
    await commit(screen.panel, 'sc-cast-name-spk1');

    expect(nameOf(screen, 'spk1')).toBe('Lin');
    expect(castSaves(world, 'rename')).toHaveLength(0);
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('common.characterDuplicate'),
      tone: 'warning',
    });
  });

  it('removes a character nobody speaks as, and protects the others', async () => {
    const world = createScriptingWorld({ script: castedScript() });
    const screen = await mount();

    expect(isDisabled(screen.panel, 'sc-cast-del-spk1')).toBe(true);
    expect(text(screen.panel, 'sc-cast-spk1')).toContain('1');
    expect(isDisabled(screen.panel, 'sc-cast-del-spk2')).toBe(false);

    await press(screen.panel, 'sc-cast-del-spk2');

    await eventually(screen.panel, () => expect(find(screen.panel, 'sc-cast-spk2')).toBeNull());
    expect(castSaves(world, 'remove')).toEqual([{ projectId: AUDIOBOOK_PROJECT_ID, id: 'spk2' }]);
    expect(world.scripting.script?.cast.map((member) => member.id)).toEqual(['spk1']);
  });

  it('imports the characters of the knowledge base once', async () => {
    const world = createScriptingWorld();
    const screen = await mount();

    await press(screen.panel, 'sc-cast-import-btn');

    await eventually(screen.panel, () => expect(find(screen.panel, 'sc-cast-kb-2')).not.toBeNull());
    expect(castSaves(world, 'import')).toEqual([
      {
        projectId: AUDIOBOOK_PROJECT_ID,
        candidates: [
          { id: 'kb-1', name: 'Lin' },
          { id: 'kb-2', name: 'Wei' },
        ],
      },
    ]);
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('scripting.inspector.cast.imported', { n: 2 }),
      tone: 'success',
    });

    await press(screen.panel, 'sc-cast-import-btn');

    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('scripting.inspector.cast.importNone'),
      tone: 'info',
    });
    expect(world.scripting.script?.cast).toHaveLength(2);
  });

  it('imports only the characters that are not in the cast yet', async () => {
    const script = audiobookScript([chapterUnitWith(1, null)]);
    script.cast = [castMember('spk1', 'lin', 0)];
    const world = createScriptingWorld({ script });
    const screen = await mount();

    await press(screen.panel, 'sc-cast-import-btn');

    expect(lastToast(world.toasts)?.message).toBe(
      world.language.translate('scripting.inspector.cast.imported', { n: 1 }),
    );
    await eventually(screen.panel, () => expect(find(screen.panel, 'sc-cast-kb-2')).not.toBeNull());
    expect(find(screen.panel, 'sc-cast-kb-1')).toBeNull();
  });

  it('cannot import before the novel has been analysed', async () => {
    createScriptingWorld({ analyzed: [] });
    const screen = await mount();

    expect(isDisabled(screen.panel, 'sc-cast-import-btn')).toBe(true);
  });

  it('names the episode of a film from the inspector', async () => {
    const world = createScriptingWorld({ script: filmScript() });
    const screen = await mount(FILM_PROJECT_ID);
    expect(text(screen.panel, 'scripting-inspector-cast-empty')).toBe(
      world.language.translate('scripting.inspector.cast.empty'),
    );

    await type(screen.panel, 'sc-unit-title', '  The Pilot ');
    await commit(screen.panel, 'sc-unit-title');

    await eventually(screen.panel, () =>
      expect(world.ipc.called('preproduction_scripting_unit_save')).toBe(1),
    );
    expect(world.ipc.lastArgs('preproduction_scripting_unit_save')).toMatchObject({
      projectId: FILM_PROJECT_ID,
      unit: { id: 'U01', title: 'The Pilot' },
    });
    expect(world.scripting.unit('U01')?.title).toBe('The Pilot');
    expect((find(screen.panel, 'sc-unit-title') as HTMLInputElement).value).toBe('The Pilot');
  });
});
