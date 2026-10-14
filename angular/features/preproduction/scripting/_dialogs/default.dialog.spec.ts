import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ScriptBlock } from '@services/models/scripting.models';
import { describe, expect, it } from 'vitest';

import { eventually, find, flush } from '../../../../testing/dom';
import { CHAPTER_CONTENT, enterWorkspace } from '../../../../testing/novel-fixtures';
import { AUDIOBOOK_PROJECT_ID, chapterIdOf } from '../../../../testing/scripting-fixtures';
import { createScriptingWorld, FILM_PROJECT_ID } from '../../../../testing/scripting-fixtures';
import { filmScript, ScriptingWorld } from '../../../../testing/scripting-fixtures';
import { lastToast } from '../../../../testing/toasts';
import { ScriptingEditorPanel } from '../editor/container.panel';
import { ScriptingDialogsService } from '../scripting.dialogs.service';
import { ScriptingDefaultDialog } from './default.dialog';

interface Screen {
  dialog: ComponentFixture<ScriptingDefaultDialog>;
  editor: ComponentFixture<ScriptingEditorPanel>;
}

async function mount(projectId: number): Promise<Screen> {
  await enterWorkspace();
  const editor = TestBed.createComponent(ScriptingEditorPanel);
  editor.componentRef.setInput('projectId', projectId);
  const dialog = TestBed.createComponent(ScriptingDefaultDialog);
  await flush(editor);
  await flush(dialog);
  await eventually(editor, () => expect(find(editor, 'sc-root')).not.toBeNull());
  return { dialog, editor };
}

function savedBlocks(world: ScriptingWorld): ScriptBlock[] {
  return world.scripting.blocksOf(chapterIdOf(1));
}

describe('ScriptingDefaultDialog', () => {
  it('turns the source paragraphs into narration and reports it', async () => {
    const world = createScriptingWorld();
    const screen = await mount(AUDIOBOOK_PROJECT_ID);
    await eventually(screen.editor, () =>
      expect(find(screen.editor, 'scripting-empty-source')).not.toBeNull(),
    );

    TestBed.inject(ScriptingDialogsService).openDefault(AUDIOBOOK_PROJECT_ID);
    await flush(screen.dialog);

    await eventually(screen.editor, () =>
      expect(find(screen.editor, 'sc-blk-B100')).not.toBeNull(),
    );
    expect(world.ipc.called('preproduction_scripting_unit_save')).toBe(1);
    expect(savedBlocks(world)).toMatchObject([
      { id: 'B100', type: 'narration', text: CHAPTER_CONTENT, ref: '1.1' },
    ]);
    expect(TestBed.inject(ScriptingDialogsService).request()).toBeNull();
    expect(lastToast(world.toasts)).toMatchObject({
      message: world.language.translate('scripting.dialog.default.toast'),
    });
    expect(find(screen.editor, 'scripting-empty-root')).toBeNull();
  });

  it('closes quietly when the unit has no source to narrate', async () => {
    const world = createScriptingWorld({ script: filmScript() });
    const screen = await mount(FILM_PROJECT_ID);

    TestBed.inject(ScriptingDialogsService).openDefault(FILM_PROJECT_ID);
    await flush(screen.dialog);

    expect(TestBed.inject(ScriptingDialogsService).request()).toBeNull();
    expect(world.toasts.items()).toHaveLength(0);
    expect(world.ipc.called('preproduction_scripting_unit_save')).toBe(0);
    expect(find(screen.editor, 'scripting-empty-root')).not.toBeNull();
  });
});
