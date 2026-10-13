import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AnalyzedChapter, KnowledgeEdit, KnowledgeEditResult } from '@services/models/novel.models';
import { KnowledgeEntity, KnowledgeFact, KnowledgeItem } from '@services/models/novel.models';
import { KnowledgeLang, OntologyView, WireKnowledge } from '@services/models/novel.models';
import { ChapterRow, KnowledgeEvidence, NovelSummary } from '@services/models/novel.models';
import { PipelineSnapshot } from '@services/models/pipeline.models';
import { DialogHost } from '@shared/dialogs/dialog-host.component';
import { describe, expect, it } from 'vitest';

import { assignAgent } from '../../../testing/agents';
import { all, commit, eventually, find, flush, isDisabled } from '../../../testing/dom';
import { pick, press, states, text, type } from '../../../testing/dom';
import { FakeIpc } from '../../../testing/fake-ipc';
import { CHAPTER, mountNovelPanel, NOVEL, NOVEL_ID } from '../../../testing/novel-fixtures';
import { replyNovelWorkspace } from '../../../testing/novel-fixtures';
import { PipelineScope, pipelineSnapshot, pipelineTask } from '../../../testing/pipelines';
import { lastToast } from '../../../testing/toasts';
import { createTestWorld, TestWorld } from '../../../testing/world';
import { KnowledgeTab } from '../novel.knowledge.models';
import { NovelKnowledgeService } from '../novel.knowledge.service';
import { NovelKnowledgePanel } from './container.panel';

interface World extends TestWorld {
  book: KnowledgeBook;
}

type Fixture = ComponentFixture<NovelKnowledgePanel>;

type MergeEdit = Extract<KnowledgeEdit, { k: 'merge' }>;

const DISK_FULL = { code: 'io', detail: 'disk is full' };
const LANG: KnowledgeLang = 'src';

const ANALYSIS_SCOPE: PipelineScope = { kind: 'analysis', novelId: NOVEL_ID, target: LANG };

const SOURCE_NOVEL: NovelSummary = { ...NOVEL, lang: 'VI' };

const ONTOLOGY: OntologyView = {
  version: 1,
  yaml: '# ontology\n',
  types: [
    { key: 'persona', abstract: false, properties: [] },
    { key: 'character', abstract: true, properties: [] },
    { key: 'location', abstract: false, properties: [] },
  ],
  predicates: [
    {
      key: 'persona_of',
      kind: 'relationship',
      domain: ['persona'],
      range: ['character'],
      limit: false,
    },
  ],
  rules: [
    { id: 'entity_duplicate', severity: 'warning' },
    { id: 'source_stale', severity: 'warning' },
  ],
};

const LINKED_ONTOLOGY: OntologyView = {
  ...ONTOLOGY,
  rules: [...ONTOLOGY.rules, { id: 'persona_link', severity: 'error' }],
};

const ANALYZED: Record<number, AnalyzedChapter> = {
  1: { at: '2026-12-01T10:00:00Z', entities: 3, facts: 1, stale: false },
};

const LAM = entityItem('p1', 'persona', 'Lam', [1]);
const LAM_TRAN = entityItem('p2', 'persona', 'Lam Tran', [1, 2]);
const HERO = entityItem('c1', 'character', 'Hero', [1]);
const HARBOR = entityItem('l1', 'location', 'Harbor', [1]);
const STALE_HARBOR = entityItem('l1', 'location', 'Harbor', [1], [1]);
const VILLAIN = entityItem('c2', 'character', 'Villain', [1]);
const LAM_OF_HERO = factItem('f1', 'persona_of', 'p1', 'c1', [1]);
const LAM_OF_VILLAIN = factItem('f2', 'persona_of', 'p1', 'c2', [1]);

const TIDY_ITEMS: KnowledgeItem[] = [LAM, HERO, HARBOR, LAM_OF_HERO];
const DUPLICATE_ITEMS: KnowledgeItem[] = [LAM, LAM_TRAN, HERO, LAM_OF_HERO];
const REVIEW_ITEMS: KnowledgeItem[] = [LAM, LAM_TRAN, STALE_HARBOR];
const AMBIGUOUS_ITEMS: KnowledgeItem[] = [LAM, HERO, VILLAIN, LAM_OF_HERO, LAM_OF_VILLAIN];

function evidenceOf(chapter: number): KnowledgeEvidence {
  return { chapter, p: 1, q: `quote ${chapter}`, verified: true };
}

function entityItem(
  id: string,
  type: string,
  name: string,
  chapters: number[],
  stale: number[] = [],
): KnowledgeEntity {
  return {
    kind: 'entity',
    id,
    type,
    name,
    titles: [],
    aliases: [],
    ev: chapters.map(evidenceOf),
    stale,
  };
}

function factItem(
  id: string,
  pred: string,
  subject: string,
  object: string,
  chapters: number[],
): KnowledgeFact {
  return { kind: 'fact', id, pred, subject, object, ev: chapters.map(evidenceOf), stale: [] };
}

function chapterRow(seq: number): ChapterRow {
  const id = `c0ffee${String(seq).padStart(26, '0')}`;
  return { ...CHAPTER, id, seq, title: `Chapter ${seq}` };
}

function chapterRowAt(_: unknown, index: number): ChapterRow {
  return chapterRow(index + 1);
}

function chapterRows(count: number): ChapterRow[] {
  return Array.from({ length: count }, chapterRowAt);
}

function subtaskOf(row: ChapterRow): { id: string; label: string } {
  return { id: row.id, label: `Ch.${row.seq} ${row.title}` };
}

function queuedAnalysis(): PipelineSnapshot {
  return pipelineSnapshot(ANALYSIS_SCOPE, 'queued', pipelineTask('queued', 0));
}

function createWorld(book: KnowledgeBook, chapterCount = 1): World {
  const novel = { ...SOURCE_NOVEL, chapterCount };
  const ipc = replyNovelWorkspace(new FakeIpc(), [novel], chapterRows(chapterCount))
    .on('novel_knowledge_get', book.read.bind(book))
    .on('novel_knowledge_edit', book.edit.bind(book))
    .on('novel_knowledge_stale_accept', book.staleAccept.bind(book))
    .on('pipeline_start', queuedAnalysis);
  return { ...createTestWorld(ipc), book };
}

function showTab(tab: KnowledgeTab): void {
  const knowledge = TestBed.inject(NovelKnowledgeService);
  TestBed.tick();
  knowledge.patchView(NOVEL_ID, { lang: LANG, tab });
}

function isSettled(fixture: Fixture): boolean {
  return (
    find(fixture, 'novel-knowledge-tabbody') !== null ||
    find(fixture, 'novel-knowledge-empty') !== null
  );
}

async function openPanel(tab: KnowledgeTab): Promise<Fixture> {
  const fixture = await mountNovelPanel(
    NovelKnowledgePanel,
    'novel-knowledge',
    showTab.bind(null, tab),
  );
  await eventually(fixture, () => expect(isSettled(fixture)).toBe(true));
  return fixture;
}

async function openListWith(items: KnowledgeItem[]): Promise<{ fixture: Fixture; world: World }> {
  const world = createWorld(new KnowledgeBook(items, ANALYZED));
  const fixture = await openPanel('list');
  await eventually(fixture, () => expect(rowIds(fixture)).toHaveLength(entityCountOf(items)));
  return { fixture, world };
}

async function openReviewWith(
  items: KnowledgeItem[],
  ontology: OntologyView = ONTOLOGY,
): Promise<{ fixture: Fixture; world: World }> {
  const world = createWorld(new KnowledgeBook(items, ANALYZED, ontology));
  const fixture = await openPanel('review');
  await eventually(fixture, () => expect(cardRules(fixture).length).toBeGreaterThan(0));
  return { fixture, world };
}

function entityCountOf(items: KnowledgeItem[]): number {
  return items.filter(isEntityItem).length;
}

function isEntityItem(item: KnowledgeItem): boolean {
  return item.kind === 'entity';
}

function isRowOf(id: string, row: HTMLElement): boolean {
  return row.dataset['rowKey'] === id;
}

function rowOf(fixture: Fixture, id: string): HTMLElement | undefined {
  return all(fixture, 'novel-knowledge-list-row').find(isRowOf.bind(null, id));
}

function rowIds(fixture: Fixture): (string | undefined)[] {
  return all(fixture, 'novel-knowledge-list-row').map(rowKeyOf);
}

function rowKeyOf(row: HTMLElement): string | undefined {
  return row.dataset['rowKey'];
}

function isAction(action: string, item: HTMLElement): boolean {
  return item.dataset['action'] === action;
}

async function runRowAction(fixture: Fixture, id: string, action: string): Promise<void> {
  rowOf(fixture, id)?.querySelector<HTMLElement>('[data-testid="datatable-row-menu"]')?.click();
  await flush(fixture);
  all(fixture, 'datatable-menu-item').find(isAction.bind(null, action))?.click();
  await flush(fixture);
}

async function openEditor(fixture: Fixture, id: string): Promise<void> {
  rowOf(fixture, id)?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await flush(fixture);
  await eventually(fixture, () => expect(find(fixture, 'novel-editor-panel')).not.toBeNull());
}

async function openMerge(fixture: Fixture, id: string): Promise<void> {
  await runRowAction(fixture, id, 'merge');
  await eventually(fixture, () => expect(find(fixture, 'novel-editor-panel')).not.toBeNull());
}

function isCardOf(id: string, card: HTMLElement): boolean {
  return card.dataset['id'] === id;
}

function cardOf(fixture: Fixture, id: string): HTMLElement | undefined {
  return all(fixture, 'novel-editor-card').find(isCardOf.bind(null, id));
}

function cardState(fixture: Fixture, id: string): string | undefined {
  return cardOf(fixture, id)?.dataset['state'];
}

function selectorOf(fixture: Fixture, id: string): HTMLInputElement | null | undefined {
  return cardOf(fixture, id)?.querySelector<HTMLInputElement>(
    '[data-testid="novel-editor-select"]',
  );
}

async function selectEntity(fixture: Fixture, id: string): Promise<void> {
  selectorOf(fixture, id)?.click();
  await flush(fixture);
}

async function rename(fixture: Fixture, name: string): Promise<void> {
  await type(fixture, 'novel-editor-name', name);
  await commit(fixture, 'novel-editor-name');
}

function previewState(fixture: Fixture): (string | null)[] {
  return states(fixture, 'novel-editor-preview');
}

function issueRules(fixture: Fixture): (string | undefined)[] {
  return cardRules(fixture);
}

function cardRules(fixture: Fixture): (string | undefined)[] {
  return all(fixture, 'novel-knowledge-review-issue').map(ruleOf);
}

function ruleOf(card: HTMLElement): string | undefined {
  return card.dataset['rule'];
}

function isIssueOf(rule: string, card: HTMLElement): boolean {
  return card.dataset['rule'] === rule;
}

async function pressInIssue(fixture: Fixture, rule: string, testId: string): Promise<void> {
  const card = all(fixture, 'novel-knowledge-review-issue').find(isIssueOf.bind(null, rule));
  card?.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.click();
  await flush(fixture);
}

async function openAnalyzeDialog(fixture: Fixture): Promise<void> {
  await press(fixture, 'novel-knowledge-analyze');
  await eventually(fixture, () => expect(find(fixture, 'novel-analyze-panel')).not.toBeNull());
}

async function openDialogHost(): Promise<ComponentFixture<DialogHost>> {
  const host = TestBed.createComponent(DialogHost);
  await flush(host);
  return host;
}

describe('NovelKnowledgePanel', () => {
  it('keeps Start disabled until a provider is set', async () => {
    const world = createWorld(new KnowledgeBook());
    const fixture = await openPanel('list');

    await openAnalyzeDialog(fixture);
    expect(states(fixture, 'novel-knowledge-analyze-provider')).toEqual(['unset']);
    expect(isDisabled(fixture, 'novel-analyze-start')).toBe(true);

    await press(fixture, 'novel-analyze-start');
    expect(world.ipc.called('pipeline_start')).toBe(0);
  });

  it('analyzes the chapter and lists the entities', async () => {
    const world = createWorld(new KnowledgeBook());
    assignAgent('knowledge');
    const fixture = await openPanel('list');
    await openAnalyzeDialog(fixture);
    expect(states(fixture, 'novel-knowledge-analyze-provider')).toEqual(['ready']);
    expect(isDisabled(fixture, 'novel-analyze-start')).toBe(false);
    expect(text(fixture, 'novel-analyze-run')).toContain(
      world.language.translate('common.countChapters', { count: 1 }),
    );

    await press(fixture, 'novel-analyze-start');
    await eventually(fixture, () => expect(find(fixture, 'novel-analyze-panel')).toBeNull());

    expect(world.ipc.lastArgs('pipeline_start')).toEqual({
      kind: 'analysis',
      novelId: NOVEL_ID,
      lang: LANG,
      tasks: [
        {
          chapterId: chapterRow(1).id,
          label: 'Ch.1',
          subtasks: [{ id: chapterRow(1).id, label: 'Ch.1 Chapter 1' }],
        },
      ],
      onEvent: expect.anything(),
    });
    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'success',
        message: world.language.translate('novel.knowledge.analyze.started', { count: 1 }),
      }),
    );
    expect(isDisabled(fixture, 'novel-knowledge-analyze')).toBe(false);

    world.ipc.emit({
      type: 'started',
      pipeline: pipelineSnapshot(ANALYSIS_SCOPE, 'running', pipelineTask('running', 0.5)),
    });
    await eventually(fixture, () =>
      expect(isDisabled(fixture, 'novel-knowledge-analyze')).toBe(true),
    );

    const fetched = world.ipc.called('novel_knowledge_get');
    const listed = world.ipc.called('novel_list');
    world.book.record(TIDY_ITEMS, ANALYZED);
    world.ipc.emit({
      type: 'finished',
      pipeline: pipelineSnapshot(ANALYSIS_SCOPE, 'completed', pipelineTask('completed', 1)),
    });
    await eventually(fixture, () => expect(rowIds(fixture)).toEqual(['p1', 'c1', 'l1']));

    expect(world.ipc.called('novel_knowledge_get')).toBeGreaterThan(fetched);
    expect(world.ipc.lastArgs('novel_knowledge_get')).toEqual({ novelId: NOVEL_ID, lang: LANG });
    expect(world.ipc.called('novel_list')).toBeGreaterThan(listed);
    expect(isDisabled(fixture, 'novel-knowledge-analyze')).toBe(false);
  });

  it('splits more than five chapters into batches', async () => {
    const world = createWorld(new KnowledgeBook(), 6);
    assignAgent('knowledge');
    const fixture = await openPanel('list');
    await openAnalyzeDialog(fixture);
    expect(text(fixture, 'novel-analyze-pipeline')).toContain(
      world.language.translate('novel.knowledge.analyze.sum.batches', { batches: 2, size: 5 }),
    );

    await press(fixture, 'novel-analyze-start');
    await eventually(fixture, () => expect(world.ipc.called('pipeline_start')).toBe(1));

    const tasks = world.ipc.lastArgs('pipeline_start')?.['tasks'];
    expect(tasks).toEqual([
      {
        chapterId: chapterRow(1).id,
        label: 'Ch.1–5',
        subtasks: chapterRows(5).map(subtaskOf),
      },
      {
        chapterId: chapterRow(6).id,
        label: 'Ch.6',
        subtasks: [{ id: chapterRow(6).id, label: 'Ch.6 Chapter 6' }],
      },
    ]);
    expect(lastToast(world.toasts)?.message).toBe(
      world.language.translate('novel.knowledge.analyze.started', { count: 6 }),
    );
  });

  it.each([
    ['merge', 'p1', 'p2'],
    ['merge-reverse', 'p2', 'p1'],
  ])('resolves a duplicate with %s', async (button, keep, drop) => {
    const { fixture, world } = await openReviewWith(REVIEW_ITEMS);
    expect(issueRules(fixture)).toEqual(['entity_duplicate', 'source_stale']);
    expect(text(fixture, 'novel-knowledge-review-count')).toBe('2');

    await pressInIssue(fixture, 'entity_duplicate', `novel-knowledge-review-${button}`);
    await eventually(fixture, () => expect(issueRules(fixture)).toEqual(['source_stale']));

    expect(world.ipc.lastArgs('novel_knowledge_edit')).toEqual({
      novelId: NOVEL_ID,
      lang: LANG,
      edits: [{ k: 'merge', sources: [keep, drop], target: keep }],
    });
    expect(world.book.ids()).toEqual([keep, 'l1']);
    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'success',
        message: world.language.translate('novel.knowledge.review.done.merged'),
      }),
    );
    expect(text(fixture, 'novel-knowledge-review-count')).toBe('1');
  });

  it('keeps a stale entity as it is', async () => {
    const { fixture, world } = await openReviewWith(REVIEW_ITEMS);

    await pressInIssue(fixture, 'source_stale', 'novel-knowledge-review-stale-keep');
    await eventually(fixture, () => expect(issueRules(fixture)).toEqual(['entity_duplicate']));

    expect(world.ipc.lastArgs('novel_knowledge_stale_accept')).toEqual({
      novelId: NOVEL_ID,
      lang: LANG,
      chapters: [1],
    });
    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'success',
        message: world.language.translate('novel.knowledge.review.done.kept'),
      }),
    );
    expect(world.book.ids()).toEqual(['p1', 'p2', 'l1']);
  });

  it('shows the empty review once every issue is resolved', async () => {
    const { fixture } = await openReviewWith(REVIEW_ITEMS);

    await pressInIssue(fixture, 'source_stale', 'novel-knowledge-review-stale-keep');
    await pressInIssue(fixture, 'entity_duplicate', 'novel-knowledge-review-merge');
    await eventually(fixture, () =>
      expect(find(fixture, 'novel-knowledge-review-empty')).not.toBeNull(),
    );

    expect(issueRules(fixture)).toEqual([]);
    expect(find(fixture, 'novel-knowledge-review-count')).toBeNull();
  });

  it.each([
    ['entity_duplicate', 'novel-knowledge-review-merge', 'novel_knowledge_edit'],
    ['source_stale', 'novel-knowledge-review-stale-keep', 'novel_knowledge_stale_accept'],
  ])('reports a failed %s resolution', async (rule, button, command) => {
    const { fixture, world } = await openReviewWith(REVIEW_ITEMS);
    world.ipc.fail(command, DISK_FULL);

    await pressInIssue(fixture, rule, button);
    await eventually(fixture, () => expect(world.toasts.items()).toHaveLength(1));

    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'danger',
        message: world.language.translate('common.errorGeneric', { detail: 'disk is full' }),
      }),
    );
    expect(issueRules(fixture)).toEqual(['entity_duplicate', 'source_stale']);
  });

  it('renames an entity from the editor dialog', async () => {
    const { fixture, world } = await openListWith(TIDY_ITEMS);
    await openEditor(fixture, 'l1');
    expect(previewState(fixture)).toEqual(['idle']);
    expect(isDisabled(fixture, 'novel-editor-confirm')).toBe(true);

    await rename(fixture, '  Port Town  ');
    expect(previewState(fixture)).toEqual(['clean']);
    expect(isDisabled(fixture, 'novel-editor-confirm')).toBe(false);
    await press(fixture, 'novel-editor-confirm');
    await eventually(fixture, () => expect(find(fixture, 'novel-editor-panel')).toBeNull());

    expect(world.ipc.lastArgs('novel_knowledge_edit')).toEqual({
      novelId: NOVEL_ID,
      lang: LANG,
      edits: [{ k: 'rename', id: 'l1', name: 'Port Town' }],
    });
    expect(rowOf(fixture, 'l1')?.textContent).toContain('Port Town');
    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'success',
        message: world.language.translate('novel.knowledge.edit.applied', { count: 1, left: 0 }),
      }),
    );
  });

  it('blocks an empty entity name', async () => {
    const { fixture, world } = await openListWith(TIDY_ITEMS);
    await openEditor(fixture, 'l1');

    await rename(fixture, '   ');

    expect(find(fixture, 'novel-editor-name-error')).not.toBeNull();
    expect(previewState(fixture)).toEqual(['invalid']);
    expect(isDisabled(fixture, 'novel-editor-confirm')).toBe(true);
    await press(fixture, 'novel-editor-confirm');
    expect(world.ipc.called('novel_knowledge_edit')).toBe(0);
  });

  it('keeps the editor open when the edit fails', async () => {
    const { fixture, world } = await openListWith(TIDY_ITEMS);
    world.ipc.fail('novel_knowledge_edit', DISK_FULL);
    await openEditor(fixture, 'l1');

    await rename(fixture, 'Port Town');
    await press(fixture, 'novel-editor-confirm');
    await eventually(fixture, () => expect(world.toasts.items()).toHaveLength(1));

    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'danger',
        message: world.language.translate('common.errorGeneric', { detail: 'disk is full' }),
      }),
    );
    expect(find(fixture, 'novel-editor-panel')).not.toBeNull();
    expect(rowOf(fixture, 'l1')?.textContent).toContain('Harbor');
  });

  it('merges two entities of the same type', async () => {
    const { fixture, world } = await openListWith(DUPLICATE_ITEMS);
    await openMerge(fixture, 'p1');
    expect(isDisabled(fixture, 'novel-editor-merge')).toBe(true);

    await selectEntity(fixture, 'p2');
    expect(isDisabled(fixture, 'novel-editor-merge')).toBe(false);
    await press(fixture, 'novel-editor-merge');
    expect(find(fixture, 'novel-editor-merge-form')).not.toBeNull();
    await pick(fixture, 'novel-editor-merge-target', 'p1');
    await press(fixture, 'novel-editor-merge-apply');

    expect(cardState(fixture, 'p1')).toBe('edited');
    expect(cardState(fixture, 'p2')).toBe('merged');
    expect(previewState(fixture)).toEqual(['clean']);
    await press(fixture, 'novel-editor-confirm');
    await eventually(fixture, () => expect(find(fixture, 'novel-editor-panel')).toBeNull());

    expect(world.ipc.lastArgs('novel_knowledge_edit')).toEqual({
      novelId: NOVEL_ID,
      lang: LANG,
      edits: [{ k: 'merge', sources: ['p1', 'p2'], target: 'p1' }],
    });
    await eventually(fixture, () => expect(rowIds(fixture)).toEqual(['p1', 'c1']));
    expect(lastToast(world.toasts)).toEqual(
      expect.objectContaining({
        tone: 'success',
        message: world.language.translate('novel.knowledge.edit.applied', { count: 1, left: 0 }),
      }),
    );
  });

  it('locks entities of another type while merging', async () => {
    const { fixture, world } = await openReviewWith(AMBIGUOUS_ITEMS, LINKED_ONTOLOGY);
    expect(issueRules(fixture)).toEqual(['persona_link']);
    await pressInIssue(fixture, 'persona_link', 'novel-knowledge-review-edit');
    await eventually(fixture, () => expect(find(fixture, 'novel-editor-panel')).not.toBeNull());
    expect(selectorOf(fixture, 'p1')?.disabled).toBe(false);

    await selectEntity(fixture, 'c1');

    expect(selectorOf(fixture, 'c1')?.checked).toBe(true);
    expect(selectorOf(fixture, 'c2')?.disabled).toBe(false);
    expect(selectorOf(fixture, 'p1')?.disabled).toBe(true);
    await selectEntity(fixture, 'p1');
    expect(selectorOf(fixture, 'p1')?.checked).toBe(false);
    expect(isDisabled(fixture, 'novel-editor-merge')).toBe(true);

    await selectEntity(fixture, 'c2');
    expect(isDisabled(fixture, 'novel-editor-merge')).toBe(false);
    expect(world.ipc.called('novel_knowledge_edit')).toBe(0);
  });

  it('deletes an entity after confirmation', async () => {
    const { fixture, world } = await openListWith(TIDY_ITEMS);
    const host = await openDialogHost();

    await runRowAction(fixture, 'l1', 'delete');
    await eventually(host, () => expect(find(host, 'dialog-host-panel')).not.toBeNull());
    expect(text(host, 'dialog-host-message')).toBe(
      world.language.translate('novel.knowledge.remove.message', { name: 'Harbor' }),
    );
    expect(world.ipc.called('novel_knowledge_edit')).toBe(0);

    await press(host, 'dialog-host-accept');
    await eventually(host, () => expect(find(host, 'dialog-host-panel')).toBeNull());
    await eventually(fixture, () => expect(rowIds(fixture)).toEqual(['p1', 'c1']));

    expect(world.ipc.lastArgs('novel_knowledge_edit')).toEqual({
      novelId: NOVEL_ID,
      lang: LANG,
      edits: [{ k: 'del', id: 'l1' }],
    });
    expect(world.toasts.items()).toHaveLength(0);
  });

  it('keeps the entity when the delete is cancelled', async () => {
    const { fixture, world } = await openListWith(TIDY_ITEMS);
    const host = await openDialogHost();

    await runRowAction(fixture, 'l1', 'delete');
    await eventually(host, () => expect(find(host, 'dialog-host-panel')).not.toBeNull());
    await press(host, 'dialog-host-cancel');
    await eventually(host, () => expect(find(host, 'dialog-host-panel')).toBeNull());

    expect(world.ipc.called('novel_knowledge_edit')).toBe(0);
    expect(rowIds(fixture)).toEqual(['p1', 'c1', 'l1']);
    expect(world.toasts.items()).toHaveLength(0);
  });

  it('keeps the confirmation open when delete fails', async () => {
    const { fixture, world } = await openListWith(TIDY_ITEMS);
    world.ipc.fail('novel_knowledge_edit', DISK_FULL);
    const host = await openDialogHost();

    await runRowAction(fixture, 'l1', 'delete');
    await eventually(host, () => expect(find(host, 'dialog-host-panel')).not.toBeNull());
    await press(host, 'dialog-host-accept');
    await eventually(host, () => expect(find(host, 'dialog-host-error')).not.toBeNull());

    expect(text(host, 'dialog-host-error')).not.toBe('');
    expect(find(host, 'dialog-host-panel')).not.toBeNull();
    expect(rowIds(fixture)).toEqual(['p1', 'c1', 'l1']);
    expect(world.book.ids()).toEqual(['p1', 'c1', 'l1', 'f1']);
  });
});

function isRemapped(remap: Record<string, string>, item: KnowledgeItem): boolean {
  return item.id in remap;
}

function isNotRemapped(remap: Record<string, string>, item: KnowledgeItem): boolean {
  return !isRemapped(remap, item);
}

function retargeted(remap: Record<string, string>, item: KnowledgeItem): KnowledgeItem {
  if (item.kind !== 'fact') {
    return item;
  }
  const object = item.object === null ? null : (remap[item.object] ?? item.object);
  return { ...item, subject: remap[item.subject] ?? item.subject, object };
}

function dependsOn(id: string, item: KnowledgeItem): boolean {
  return item.kind === 'fact' && (item.subject === id || item.object === id);
}

function isOtherThan(id: string, item: KnowledgeItem): boolean {
  return item.id !== id && !dependsOn(id, item);
}

function isStillStale(chapters: number[], seq: number): boolean {
  return !chapters.includes(seq);
}

function acceptStale(chapters: number[], item: KnowledgeItem): KnowledgeItem {
  return { ...item, stale: item.stale.filter(isStillStale.bind(null, chapters)) };
}

function idOf(item: KnowledgeItem): string {
  return item.id;
}

class KnowledgeBook {
  analyzed: Record<number, AnalyzedChapter>;
  items: KnowledgeItem[];

  constructor(
    items: KnowledgeItem[] = [],
    analyzed: Record<number, AnalyzedChapter> = {},
    private readonly ontology: OntologyView = ONTOLOGY,
  ) {
    this.items = structuredClone(items);
    this.analyzed = structuredClone(analyzed);
  }

  edit(args: Record<string, unknown> | undefined): KnowledgeEditResult {
    const remap: Record<string, string> = {};
    for (const edit of args?.['edits'] as KnowledgeEdit[]) {
      this.apply(edit, remap);
    }
    return { knowledge: this.wire(args), remap };
  }

  ids(): string[] {
    return this.items.map(idOf);
  }

  read(args: Record<string, unknown> | undefined): WireKnowledge {
    return this.wire(args);
  }

  record(items: KnowledgeItem[], analyzed: Record<number, AnalyzedChapter>): void {
    this.items = structuredClone(items);
    this.analyzed = structuredClone(analyzed);
  }

  staleAccept(args: Record<string, unknown> | undefined): WireKnowledge {
    const chapters = args?.['chapters'] as number[];
    this.items = this.items.map(acceptStale.bind(null, chapters));
    return this.wire(args);
  }

  private apply(edit: KnowledgeEdit, remap: Record<string, string>): void {
    if (edit.k === 'rename') {
      this.rename(edit.id, edit.name);
    } else if (edit.k === 'del') {
      this.items = this.items.filter(isOtherThan.bind(null, edit.id));
    } else if (edit.k === 'merge') {
      this.merge(edit, remap);
    }
  }

  private merge(edit: MergeEdit, remap: Record<string, string>): void {
    for (const source of edit.sources) {
      if (source !== edit.target) {
        remap[source] = edit.target;
      }
    }
    this.items = this.items
      .filter(isNotRemapped.bind(null, remap))
      .map(retargeted.bind(null, remap));
  }

  private rename(id: string, name: string): void {
    for (const item of this.items) {
      if (item.id === id && item.kind === 'entity') {
        item.name = name;
      }
    }
  }

  private wire(args: Record<string, unknown> | undefined): WireKnowledge {
    return {
      lang: args?.['lang'] as KnowledgeLang,
      ontology: this.ontology,
      items: structuredClone(this.items),
      analyzed: structuredClone(this.analyzed),
    };
  }
}
