import { ComponentFixture, TestBed } from '@angular/core/testing';
import { InspectStep, NovelSummary } from '@services/models/novel.models';
import { LanguageService } from '@shared/language/language.service';
import { describe, expect, it } from 'vitest';

import { eventually, find, flush, press, text, type } from '../../../testing/dom';
import { FakeIpc, provideFakeIpc } from '../../../testing/fake-ipc';
import { enterWorkspace, NOVEL, NOVEL_ID, NOVEL_NAME } from '../../../testing/novel-fixtures';
import { NOVEL_TITLE } from '../../../testing/novel-fixtures';
import { PACKAGE_PATH, PACKAGE_SUMMARY } from '../../../testing/novel-fixtures';
import { replyNovelWorkspace } from '../../../testing/novel-fixtures';
import { NovelDialogsService } from '../novel.dialogs.service';
import { NovelService } from '../novel.service';
import { NovelImportDialog } from './import.dialog';

interface World {
  ipc: FakeIpc;
  language: LanguageService;
}

const PACKAGE_FILE_NAME = 'this-is-the-name-of-novel.dsnovel';

const INSPECT_STEPS: InspectStep[] = ['format', 'open', 'manifest', 'chapters', 'list', 'cover'];

const IMPORT_META = {
  title: NOVEL_TITLE,
  name: NOVEL_NAME,
  author: '',
  lang: 'ZH',
  description: '',
  tags: [],
};

function createWorld(novels: NovelSummary[] = []): World {
  const ipc = replyNovelWorkspace(new FakeIpc(), novels, []);
  ipc
    .reply('novel_package_pick', PACKAGE_PATH)
    .reply('novel_package_import', NOVEL)
    .on('novel_package_inspect', inspectPackage.bind(null, ipc));
  TestBed.configureTestingModule({ providers: [provideFakeIpc(ipc)] });
  const language = TestBed.inject(LanguageService);
  language.setLanguage('en');
  return { ipc, language };
}

function inspectPackage(ipc: FakeIpc): unknown {
  for (const step of INSPECT_STEPS) {
    ipc.emit({ step, status: 'running' });
    ipc.emit({ step, status: 'ok' });
  }
  return PACKAGE_SUMMARY;
}

async function open(): Promise<ComponentFixture<NovelImportDialog>> {
  const fixture = TestBed.createComponent(NovelImportDialog);
  TestBed.inject(NovelDialogsService).openImport();
  await flush(fixture);
  await enterWorkspace();
  await flush(fixture);
  return fixture;
}

async function reachCheck(fixture: ComponentFixture<NovelImportDialog>): Promise<void> {
  await press(fixture, 'novel-import-pick');
  await press(fixture, 'novel-import-check');
  await eventually(fixture, () => expect(find(fixture, 'novel-import-progress')).not.toBeNull());
}

async function reachPreview(fixture: ComponentFixture<NovelImportDialog>): Promise<void> {
  await reachCheck(fixture);
  await eventually(fixture, () => expect(find(fixture, 'novel-import-result-ok')).not.toBeNull());
  await press(fixture, 'novel-import-next');
}

function isDisabled(fixture: ComponentFixture<NovelImportDialog>, testId: string): boolean {
  return find(fixture, testId)?.querySelector('button')?.disabled ?? false;
}

describe('NovelImportDialog', () => {
  it('imports a picked package and selects the new novel', async () => {
    const world = createWorld();
    const fixture = await open();

    await press(fixture, 'novel-import-pick');
    expect(text(fixture, 'novel-import-file-name')).toBe(PACKAGE_FILE_NAME);

    await press(fixture, 'novel-import-check');
    await eventually(fixture, () => expect(find(fixture, 'novel-import-result-ok')).not.toBeNull());
    for (const step of INSPECT_STEPS) {
      expect(find(fixture, `novel-import-check-${step}`)?.classList).toContain('is-done');
    }
    expect(world.ipc.lastArgs('novel_package_inspect')?.['path']).toBe(PACKAGE_PATH);

    await press(fixture, 'novel-import-next');
    expect((find(fixture, 'novel-import-title') as HTMLInputElement).value).toBe(NOVEL_TITLE);
    expect((find(fixture, 'novel-import-display') as HTMLInputElement).value).toBe(NOVEL_NAME);
    expect(text(fixture, 'novel-import-stats')).toContain('1');

    await press(fixture, 'novel-import-submit');
    await eventually(fixture, () => expect(find(fixture, 'novel-import')).toBeNull());
    expect(world.ipc.lastArgs('novel_package_import')).toEqual({
      path: PACKAGE_PATH,
      meta: IMPORT_META,
    });
    const novels = TestBed.inject(NovelService);
    expect(novels.novels().map((novel) => novel.title)).toEqual([NOVEL_TITLE]);
    expect(novels.selectedId()).toBe(NOVEL_ID);
  });

  it('takes the package dropped on the dialog', async () => {
    const world = createWorld();
    const fixture = await open();

    world.ipc.drag('over');
    await flush(fixture);
    expect(find(fixture, 'novel-import-drop')?.classList).toContain('is-over');

    world.ipc.drag('drop', [PACKAGE_PATH]);
    await flush(fixture);

    expect(text(fixture, 'novel-import-file-name')).toBe(PACKAGE_FILE_NAME);
    expect(isDisabled(fixture, 'novel-import-check')).toBe(false);
    expect(world.ipc.called('novel_package_pick')).toBe(0);
  });

  it('explains a package that is not a novel package', async () => {
    const world = createWorld();
    world.ipc.fail('novel_package_inspect', { code: 'package_format', detail: 'not a zip' });
    const fixture = await open();

    await reachCheck(fixture);

    await eventually(fixture, () =>
      expect(find(fixture, 'novel-import-result-bad')).not.toBeNull(),
    );
    expect(text(fixture, 'novel-import-error')).toBe(
      world.language.translate('novel.import.error.badFormat', { name: PACKAGE_FILE_NAME }),
    );
    expect(isDisabled(fixture, 'novel-import-next')).toBe(true);
    expect(find(fixture, 'novel-import-result-ok')).toBeNull();
  });

  it('keeps the dialog on the form when the title is cleared', async () => {
    const world = createWorld();
    const fixture = await open();
    await reachPreview(fixture);

    await type(fixture, 'novel-import-title', '  ');
    await press(fixture, 'novel-import-submit');

    expect(find(fixture, 'novel-import-title-error')).not.toBeNull();
    expect(world.ipc.called('novel_package_import')).toBe(0);
    expect(find(fixture, 'novel-import')).not.toBeNull();
  });

  it('shows why the import failed and stays open', async () => {
    const world = createWorld();
    world.ipc.fail('novel_package_import', { code: 'io', detail: 'disk is full' });
    const fixture = await open();
    await reachPreview(fixture);

    await press(fixture, 'novel-import-submit');

    await eventually(fixture, () => expect(find(fixture, 'novel-import-failed')).not.toBeNull());
    expect(text(fixture, 'novel-import-failed')).toBe(
      world.language.translate('novel.import.error.failed', { detail: 'disk is full' }),
    );
    expect(find(fixture, 'novel-import')).not.toBeNull();
  });

  it('warns when the library already has a novel with that title', async () => {
    createWorld([NOVEL]);
    const fixture = await open();

    await reachPreview(fixture);

    expect(find(fixture, 'novel-import-duplicate')).not.toBeNull();
  });
});
