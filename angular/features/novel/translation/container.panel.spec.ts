import { ComponentFixture } from '@angular/core/testing';
import { DictChange, DictDraft, DictEntry, WireChapter } from '@services/models/novel.models';
import { WireTranslation, WireWarning } from '@services/models/novel.models';
import { PipelineSnapshot } from '@services/models/pipeline.models';
import { describe, expect, it } from 'vitest';

import { assignAgent } from '../../../testing/agents';
import { all, eventually, find, flush, isDisabled } from '../../../testing/dom';
import { press, states, text, type } from '../../../testing/dom';
import { FakeIpc } from '../../../testing/fake-ipc';
import { CHAPTER, CHAPTER_ID, EN_CHAPTER_CONTENT } from '../../../testing/novel-fixtures';
import { EN_CHAPTER_TITLE, mountNovelPanel, NO_TRANSLATION } from '../../../testing/novel-fixtures';
import { NOVEL, NOVEL_ID, replyNovelWorkspace } from '../../../testing/novel-fixtures';
import { PipelineScope, pipelineSnapshot, pipelineTask } from '../../../testing/pipelines';
import { lastToast } from '../../../testing/toasts';
import { createTestWorld, TestWorld } from '../../../testing/world';
import { TranslationStep } from '../novel.translation.models';
import { NovelTranslationPanel } from './container.panel';

interface World extends TestWorld {
  book: TranslationBook;
}

type Fixture = ComponentFixture<NovelTranslationPanel>;

const ENTRY_ID = 5;
const NOTE_TEXT = 'Keep the formal tone';
const TARGET = 'VI';

const TRANSLATION_SCOPE: PipelineScope = {
  kind: 'translation',
  novelId: NOVEL_ID,
  target: TARGET,
};

const WARNINGS: WireWarning[] = [
  { kind: 'dict', chapterId: CHAPTER_ID, n: 1, entryId: ENTRY_ID },
  { kind: 'source', chapterId: CHAPTER_ID, n: 1, entryId: null },
  { kind: 'note', chapterId: CHAPTER_ID, n: 1, entryId: null },
];

const DICT_ENTRY: DictEntry = { id: ENTRY_ID, src: '林', dst: 'Lam', type: 'name', note: '' };

function createWorld(): World {
  const book = new TranslationBook(NO_TRANSLATION);
  const ipc = replyNovelWorkspace(new FakeIpc(), [NOVEL], [CHAPTER])
    .on('novel_translation_get', book.read.bind(book))
    .on('novel_translation_warnings', book.readWarnings.bind(book))
    .on('novel_translation_dict_add', book.addEntry.bind(book))
    .on('novel_translation_guidelines_save', book.saveGuidelines.bind(book))
    .on('novel_translation_passage_save', book.savePassage.bind(book))
    .on('novel_translation_passage_dismiss', book.dismissPassage.bind(book))
    .on('novel_translation_entry_dismiss', book.dismissEntry.bind(book))
    .on('novel_translation_note_save', book.saveNote.bind(book))
    .on('pipeline_start', queuedPipeline);
  return { ...createTestWorld(ipc), book };
}

function queuedPipeline(): PipelineSnapshot {
  return pipelineSnapshot(TRANSLATION_SCOPE, 'queued', pipelineTask('queued', 0));
}

function openPanel(): Promise<Fixture> {
  return mountNovelPanel(NovelTranslationPanel, 'novel-translation-flow');
}

function isStep(step: TranslationStep, button: HTMLElement): boolean {
  return button.dataset['step'] === step;
}

async function goTo(fixture: Fixture, step: TranslationStep): Promise<void> {
  all(fixture, 'novel-translation-step').find(isStep.bind(null, step))?.click();
  await flush(fixture);
  await eventually(fixture, () => expect(activeStep(fixture)).toBe(step));
}

function activeStep(fixture: Fixture): string | undefined {
  return all(fixture, 'novel-translation-step').find(isActive)?.dataset['step'];
}

function isMode(mode: string, option: HTMLElement): boolean {
  return option.dataset['mode'] === mode;
}

function isNotNote(warning: WireWarning): boolean {
  return warning.kind !== 'note';
}

function isOtherEntry(entryId: unknown, warning: WireWarning): boolean {
  return warning.entryId !== entryId;
}

function isOtherPassage(n: unknown, warning: WireWarning): boolean {
  return warning.kind !== 'source' || warning.n !== n;
}

function isActive(button: HTMLElement): boolean {
  return button.classList.contains('is-active');
}

async function openRunDialog(fixture: Fixture): Promise<void> {
  await goTo(fixture, 'trans');
  await press(fixture, 'novel-translation-pipeline-start');
  await eventually(fixture, () =>
    expect(find(fixture, 'novel-translation-run-panel')).not.toBeNull(),
  );
}

async function addEntry(fixture: Fixture, src: string, dst: string): Promise<void> {
  await press(fixture, 'novel-translation-dict-new');
  await type(fixture, 'novel-translation-dict-draft-src', src);
  await type(fixture, 'novel-translation-dict-draft-dst', dst);
  await press(fixture, 'novel-translation-dict-add');
}

function dictRows(fixture: Fixture): string[] {
  return all(fixture, 'novel-translation-dict-row').map(rowText);
}

function rowText(row: HTMLElement): string {
  return (row.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function statusBadge(fixture: Fixture): string {
  return text(fixture, 'novel-translation-pipeline-status');
}

function warnCards(fixture: Fixture): number {
  return all(fixture, 'novel-translation-warn-card').length;
}

describe('NovelTranslationPanel', () => {
  it('adds a dictionary entry', async () => {
    const world = createWorld();
    const fixture = await openPanel();

    await addEntry(fixture, '林', 'Lam');
    await eventually(fixture, () => expect(dictRows(fixture)).toHaveLength(1));

    expect(world.ipc.lastArgs('novel_translation_dict_add')).toEqual({
      novelId: NOVEL_ID,
      target: TARGET,
      input: { src: '林', dst: 'Lam', type: 'term', note: '' },
    });
    expect(dictRows(fixture)[0]).toContain('林');
    expect(dictRows(fixture)[0]).toContain('Lam');
    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'success',
        message: world.language.translate('novel.translation.dict.added'),
      }),
    );
    expect(find(fixture, 'novel-translation-dict-draft-src')).toBeNull();
  });

  it('warns when a new entry flags passages', async () => {
    const world = createWorld();
    world.book.flagged = 2;
    const fixture = await openPanel();

    await addEntry(fixture, '林', 'Lam');
    await eventually(fixture, () => expect(world.toasts.items()).toHaveLength(1));

    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'warning',
        message: world.language.translate('novel.translation.dict.addedFlagged', { count: 2 }),
      }),
    );
  });

  it.each([
    ['林', ''],
    ['', 'Lam'],
    ['  ', '  '],
  ])('sends nothing for source %j and translation %j', async (src, dst) => {
    const world = createWorld();
    const fixture = await openPanel();

    await addEntry(fixture, src, dst);

    expect(world.ipc.called('novel_translation_dict_add')).toBe(0);
    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'warning',
        message: world.language.translate('novel.translation.dict.required'),
      }),
    );
    expect(find(fixture, 'novel-translation-dict-draft-src')).not.toBeNull();
  });

  it('reports a duplicate dictionary entry', async () => {
    const world = createWorld();
    world.ipc.fail('novel_translation_dict_add', { code: 'dictionary_duplicate', detail: 'dup' });
    const fixture = await openPanel();

    await addEntry(fixture, '林', 'Lam');
    await eventually(fixture, () => expect(world.toasts.items()).toHaveLength(1));

    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'warning',
        message: world.language.translate('novel.error.dictionaryDuplicate'),
      }),
    );
    expect(world.book.dict).toHaveLength(0);
    expect(find(fixture, 'novel-translation-dict-draft-src')).not.toBeNull();
  });

  it('saves guidelines and reports an unchanged save', async () => {
    const world = createWorld();
    const fixture = await openPanel();
    await goTo(fixture, 'guide');

    await type(fixture, 'novel-translation-guide-prompt', '  Keep names  ');
    await press(fixture, 'novel-translation-guide-save');
    await eventually(fixture, () => expect(world.toasts.items()).toHaveLength(1));

    expect(world.ipc.lastArgs('novel_translation_guidelines_save')).toEqual({
      novelId: NOVEL_ID,
      target: TARGET,
      text: '  Keep names  ',
    });
    expect(world.book.guidelines).toBe('Keep names');
    expect(lastToast(world.toasts)?.message).toBe(
      world.language.translate('novel.translation.guide.saved', { count: 0 }),
    );
    const field = find(fixture, 'novel-translation-guide-prompt') as HTMLTextAreaElement;
    expect(field.value).toBe('Keep names');

    await press(fixture, 'novel-translation-guide-save');
    await eventually(fixture, () => expect(world.toasts.items()).toHaveLength(2));

    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'warning',
        message: world.language.translate('novel.reader.unchanged'),
      }),
    );
  });

  it('keeps Start disabled until a provider is set', async () => {
    const world = createWorld();
    const fixture = await openPanel();

    await openRunDialog(fixture);
    expect(states(fixture, 'novel-translation-run-provider')).toEqual(['unset']);
    expect(isDisabled(fixture, 'novel-translation-run-start')).toBe(true);

    await press(fixture, 'novel-translation-run-start');
    expect(world.ipc.called('pipeline_start')).toBe(0);
  });

  it('translates the chapter through the run dialog', async () => {
    const world = createWorld();
    assignAgent('translation');
    const fixture = await openPanel();
    await openRunDialog(fixture);
    expect(states(fixture, 'novel-translation-run-provider')).toEqual(['ready']);
    expect(statusBadge(fixture)).toBe(world.language.translate('novel.translation.status.none'));

    expect(isDisabled(fixture, 'novel-translation-run-start')).toBe(false);
    await press(fixture, 'novel-translation-run-start');
    await eventually(fixture, () =>
      expect(find(fixture, 'novel-translation-run-panel')).toBeNull(),
    );

    expect(world.ipc.lastArgs('pipeline_start')).toMatchObject({
      novelId: NOVEL_ID,
      target: TARGET,
      tasks: [{ chapterId: CHAPTER_ID, passage: null }],
    });
    expect(lastToast(world.toasts)?.message).toBe(
      world.language.translate('novel.translation.run.started', { count: 1 }),
    );

    world.ipc.emit({
      type: 'started',
      pipeline: pipelineSnapshot(TRANSLATION_SCOPE, 'running', pipelineTask('running', 0.5)),
    });
    await eventually(fixture, () =>
      expect(statusBadge(fixture)).toBe(
        world.language.translate('novel.translation.status.running'),
      ),
    );

    const fetched = world.ipc.called('novel_translation_get');
    world.book.translate(CHAPTER_ID, EN_CHAPTER_CONTENT);
    world.ipc.emit({
      type: 'finished',
      pipeline: pipelineSnapshot(TRANSLATION_SCOPE, 'completed', pipelineTask('completed', 1)),
    });
    await eventually(fixture, () =>
      expect(statusBadge(fixture)).toBe(world.language.translate('novel.translation.status.done')),
    );
    expect(world.ipc.called('novel_translation_get')).toBeGreaterThan(fetched);
  });

  it('chooses every chapter from the scope radios', async () => {
    const world = createWorld();
    assignAgent('translation');
    world.book.translate(CHAPTER_ID, EN_CHAPTER_CONTENT);
    const fixture = await openPanel();
    await openRunDialog(fixture);

    expect(isDisabled(fixture, 'novel-translation-run-start')).toBe(true);
    const everyChapter = all(fixture, 'novel-translation-run-mode').find(isMode.bind(null, 'all'));
    everyChapter?.querySelector<HTMLInputElement>('input[type=radio]')?.click();
    await flush(fixture);
    await press(fixture, 'novel-translation-run-overwrite');
    expect(isDisabled(fixture, 'novel-translation-run-start')).toBe(false);
    await press(fixture, 'novel-translation-run-start');
    await eventually(fixture, () => expect(world.ipc.called('pipeline_start')).toBe(1));

    expect(world.ipc.lastArgs('pipeline_start')).toMatchObject({
      tasks: [{ chapterId: CHAPTER_ID, passage: null }],
    });
  });

  it('shows the translated paragraph in the result step', async () => {
    const world = createWorld();
    world.book.translate(CHAPTER_ID, EN_CHAPTER_CONTENT);
    const fixture = await openPanel();

    await goTo(fixture, 'result');
    await eventually(fixture, () =>
      expect(text(fixture, 'novel-translation-result-text')).toBe(EN_CHAPTER_CONTENT),
    );

    expect(all(fixture, 'novel-translation-result-pair')).toHaveLength(1);
    expect(world.ipc.lastArgs('novel_chapter_read')).toEqual({
      novelId: NOVEL_ID,
      chapterId: CHAPTER_ID,
    });
  });

  it('saves an edited translated paragraph', async () => {
    const world = createWorld();
    world.book.translate(CHAPTER_ID, EN_CHAPTER_CONTENT);
    const fixture = await openPanel();
    await goTo(fixture, 'result');
    await eventually(fixture, () =>
      expect(find(fixture, 'novel-translation-result-text')).not.toBeNull(),
    );

    await press(fixture, 'novel-translation-result-text');
    await type(fixture, 'novel-translation-result-textarea', 'The edited paragraph');
    await press(fixture, 'novel-translation-result-save');
    await eventually(fixture, () =>
      expect(text(fixture, 'novel-translation-result-text')).toBe('The edited paragraph'),
    );

    expect(world.ipc.lastArgs('novel_translation_passage_save')).toEqual({
      novelId: NOVEL_ID,
      target: TARGET,
      chapterId: CHAPTER_ID,
      n: 1,
      text: 'The edited paragraph',
    });
    expect(lastToast(world.toasts)?.message).toBe(
      world.language.translate('novel.translation.result.saved'),
    );
  });

  it('adds a note to a translated paragraph', async () => {
    const world = createWorld();
    world.book.translate(CHAPTER_ID, EN_CHAPTER_CONTENT);
    const fixture = await openPanel();
    await goTo(fixture, 'result');
    await eventually(fixture, () =>
      expect(find(fixture, 'novel-translation-result-note-open')).not.toBeNull(),
    );

    await press(fixture, 'novel-translation-result-note-open');
    await type(fixture, 'novel-translation-result-note-input', NOTE_TEXT);
    await press(fixture, 'novel-translation-result-note-save');
    await eventually(fixture, () =>
      expect(text(fixture, 'novel-translation-result-note')).toBe(NOTE_TEXT),
    );

    expect(world.ipc.lastArgs('novel_translation_note_save')).toEqual({
      novelId: NOVEL_ID,
      target: TARGET,
      chapterId: CHAPTER_ID,
      n: 1,
      text: NOTE_TEXT,
    });
  });

  it.each([
    ['dict', 'novel_translation_entry_dismiss', ENTRY_ID],
    ['source', 'novel_translation_passage_dismiss', null],
  ] as const)('dismisses a %s warning', async (kind, command, entryId) => {
    const world = createWorld();
    world.book.seedWarnings(WARNINGS);
    const fixture = await openPanel();
    await goTo(fixture, 'warn');
    await press(fixture, `novel-translation-warn-filter-${kind}`);
    expect(warnCards(fixture)).toBe(1);

    await press(fixture, 'novel-translation-warn-dismiss');
    await eventually(fixture, () => expect(warnCards(fixture)).toBe(0));

    expect(world.ipc.lastArgs(command)).toEqual({
      novelId: NOVEL_ID,
      target: TARGET,
      chapterId: CHAPTER_ID,
      n: 1,
      entryId,
    });
    expect(text(fixture, 'novel-translation-warn-filter-all')).toBe(
      `${world.language.translate('common.all')} 2`,
    );
  });

  it('clears a note warning by saving an empty note', async () => {
    const world = createWorld();
    world.book.seedWarnings(WARNINGS);
    const fixture = await openPanel();
    await goTo(fixture, 'warn');
    await press(fixture, 'novel-translation-warn-filter-note');
    expect(warnCards(fixture)).toBe(1);

    await press(fixture, 'novel-translation-warn-dismiss');
    await eventually(fixture, () => expect(warnCards(fixture)).toBe(0));

    expect(world.ipc.lastArgs('novel_translation_note_save')).toEqual({
      novelId: NOVEL_ID,
      target: TARGET,
      chapterId: CHAPTER_ID,
      n: 1,
      text: '',
    });
    expect(world.ipc.called('novel_translation_entry_dismiss')).toBe(0);
    expect(world.ipc.called('novel_translation_passage_dismiss')).toBe(0);
  });
});

class TranslationBook {
  chapters: Record<string, WireChapter>;
  dict: DictEntry[];
  flagged = 0;
  guidelines: string;
  warnings: WireWarning[];
  private nextEntryId = 1;

  constructor(initial: WireTranslation) {
    this.chapters = { ...initial.chapters };
    this.dict = [...initial.dict];
    this.guidelines = initial.guidelines;
    this.warnings = [...initial.warnings];
  }

  addEntry(args: Record<string, unknown> | undefined): DictChange {
    const draft = args?.['input'] as DictDraft;
    const entry: DictEntry = { id: this.nextEntryId++, ...draft };
    this.dict.push(entry);
    return { entry, flagged: this.flagged };
  }

  dismissEntry(args: Record<string, unknown> | undefined): WireChapter {
    this.warnings = this.warnings.filter(isOtherEntry.bind(null, args?.['entryId']));
    return this.chapterOf(args);
  }

  dismissPassage(args: Record<string, unknown> | undefined): WireChapter {
    this.warnings = this.warnings.filter(isOtherPassage.bind(null, args?.['n']));
    return this.chapterOf(args);
  }

  read(): WireTranslation {
    return {
      guidelines: this.guidelines,
      dict: [...this.dict],
      chapters: structuredClone(this.chapters),
      warnings: [...this.warnings],
    };
  }

  readWarnings(): WireWarning[] {
    return this.warnings;
  }

  saveGuidelines(args: Record<string, unknown> | undefined): boolean {
    const next = String(args?.['text']).trim();
    const changed = next !== this.guidelines;
    this.guidelines = next;
    return changed;
  }

  saveNote(args: Record<string, unknown> | undefined): WireChapter {
    const note = String(args?.['text']);
    this.editPassage(args, { note });
    if (!note) {
      this.warnings = this.warnings.filter(isNotNote);
    }
    return this.chapterOf(args);
  }

  savePassage(args: Record<string, unknown> | undefined): WireChapter {
    this.editPassage(args, { text: String(args?.['text']) });
    return this.chapterOf(args);
  }

  seedWarnings(warnings: WireWarning[]): void {
    this.translate(CHAPTER_ID, EN_CHAPTER_CONTENT, 'Check this');
    this.dict.push(DICT_ENTRY);
    this.warnings = [...warnings];
  }

  translate(chapterId: string, content: string, note = ''): void {
    this.chapters[chapterId] = {
      title: EN_CHAPTER_TITLE,
      paragraphs: [{ n: 1, originalHashcheck: 'hash-1', text: content, note }],
    };
  }

  private chapterOf(args: Record<string, unknown> | undefined): WireChapter {
    return this.chapters[String(args?.['chapterId'])];
  }

  private editPassage(
    args: Record<string, unknown> | undefined,
    patch: { note?: string; text?: string },
  ): void {
    const chapter = this.chapterOf(args);
    for (const paragraph of chapter.paragraphs) {
      if (paragraph.n === args?.['n']) {
        Object.assign(paragraph, patch);
      }
    }
  }
}
