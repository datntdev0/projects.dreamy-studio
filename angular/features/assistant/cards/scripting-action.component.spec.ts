import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AssistantActionAnswer, AssistantScriptingAction } from '@services/models/assistant.models';
import { describe, expect, it } from 'vitest';

import { diffRow, scriptingAction, textSegments } from '../../../testing/assistant-fixtures';
import { all, find, flush, press, text } from '../../../testing/dom';
import { FakeIpc } from '../../../testing/fake-ipc';
import { createTestWorld, TestWorld } from '../../../testing/world';
import { AssistantCardsScriptingAction } from './scripting-action.component';

interface Card {
  answers: AssistantActionAnswer[];
  fixture: ComponentFixture<AssistantCardsScriptingAction>;
  world: TestWorld;
}

async function mountCard(action: AssistantScriptingAction): Promise<Card> {
  const world = createTestWorld(new FakeIpc());
  const fixture = TestBed.createComponent(AssistantCardsScriptingAction);
  fixture.componentRef.setInput('action', action);
  const answers: AssistantActionAnswer[] = [];
  fixture.componentInstance.answered.subscribe((answer) => answers.push(answer));
  await flush(fixture);
  return { answers, fixture, world };
}

function ops(card: Card): (string | undefined)[] {
  return all(card.fixture, 'assistant-cards-diff-row').map((row) => row.dataset['op']);
}

function fieldOf(card: Card, field: string): HTMLElement {
  const found = all(card.fixture, 'assistant-cards-scripting-action-field').find(
    (item) => item.dataset['field'] === field,
  );
  if (!found) {
    throw new Error(`no ${field} change`);
  }
  return found;
}

function changeOf(card: Card, field: string): { from: string; to: string } {
  const item = fieldOf(card, field);
  return {
    from: item.querySelector('del')?.textContent?.trim() ?? '',
    to: item.querySelector('ins')?.textContent?.trim() ?? '',
  };
}

describe('AssistantCardsScriptingAction', () => {
  it('names the unit and its title in the heading', async () => {
    const card = await mountCard(scriptingAction('a-1'));

    expect(text(card.fixture, 'assistant-cards-action-heading')).toBe(
      `${card.world.language.translate('scripting.editor.unit.chapter')} 01 · The Road`,
    );
    expect(text(card.fixture, 'assistant-cards-action-eyebrow')).toContain(
      card.world.language.translate('assistant.card.scripting.eyebrow'),
    );
  });

  it('numbers an episode with two digits', async () => {
    const card = await mountCard(scriptingAction('a-1', { unit: 'episode', unitNo: 3 }));

    expect(text(card.fixture, 'assistant-cards-action-heading')).toBe(
      `${card.world.language.translate('scripting.editor.unit.episode')} 03 · The Road`,
    );
  });

  it('counts what the proposal adds, removes and changes', async () => {
    const card = await mountCard(
      scriptingAction('a-1', {
        diff: { ...scriptingAction('a').diff, stats: { added: 1, removed: 2, changed: 3 } },
      }),
    );

    const stats = find(card.fixture, 'assistant-cards-action-stats');

    expect(
      Array.from(stats?.querySelectorAll('span') ?? [], (item) => item.textContent?.trim()),
    ).toEqual(['+1', '−2', '~3']);
  });

  describe('the diff', () => {
    it('folds the unchanged blocks far from a change into a gap', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      expect(ops(card)).toEqual(['same', 'changed', 'added']);
      expect(text(card.fixture, 'assistant-cards-diff-gap')).toBe(
        card.world.language.translate('assistant.card.gap', { count: 2 }),
      );
    });

    it('shows every block after opening the gap and folds them again', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      await press(card.fixture, 'assistant-cards-diff-gap');

      expect(ops(card)).toEqual(['same', 'same', 'same', 'changed', 'added']);
      expect(find(card.fixture, 'assistant-cards-diff-gap')).toBeNull();
      expect(text(card.fixture, 'assistant-cards-action-toggle')).toBe(
        card.world.language.translate('assistant.card.collapse'),
      );
      await press(card.fixture, 'assistant-cards-action-toggle');
      expect(ops(card)).toEqual(['same', 'changed', 'added']);
    });

    it('offers no toggle when nothing is folded', async () => {
      const rows = [diffRow('added', 'b1', 'New line.'), diffRow('same', 'b2', 'Old line.')];
      const card = await mountCard(
        scriptingAction('a-1', { diff: { stats: { added: 1, removed: 0, changed: 0 }, rows } }),
      );

      expect(find(card.fixture, 'assistant-cards-action-toggle')).toBeNull();
      expect(ops(card)).toEqual(['added', 'same']);
    });

    it('says so when the proposal changes nothing', async () => {
      const card = await mountCard(
        scriptingAction('a-1', { diff: { stats: { added: 0, removed: 0, changed: 0 }, rows: [] } }),
      );

      expect(text(card.fixture, 'assistant-cards-diff-empty')).toBe(
        card.world.language.translate('assistant.card.noChanges'),
      );
    });

    it('marks the words that were removed and added', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      expect(text(card.fixture, 'assistant-cards-segments-del')).toBe('whispered');
      expect(text(card.fixture, 'assistant-cards-segments-ins')).toBe('spoke');
    });

    it('shows the speaker and the parenthetical of a block', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      const block = all(card.fixture, 'assistant-cards-scripting-action-block').find(
        (item) => item.dataset['blockId'] === 'b4',
      );

      expect(block?.textContent).toContain(
        card.world.language.translate('scripting.type.dialogue'),
      );
      expect(
        block
          ?.querySelector('[data-testid="assistant-cards-scripting-action-who"]')
          ?.textContent?.trim(),
      ).toBe('Lin');
      expect(block?.textContent).toContain('(softly)');
    });
  });

  describe('field changes', () => {
    it('names the speakers instead of their ids', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      expect(changeOf(card, 'who')).toEqual({
        from: card.world.language.translate('scripting.editor.narrator'),
        to: 'Lin',
      });
    });

    it('translates the block types', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      expect(changeOf(card, 'type')).toEqual({
        from: card.world.language.translate('scripting.type.narration'),
        to: card.world.language.translate('scripting.type.dialogue'),
      });
    });

    it('marks an empty value and keeps a plain one as typed', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      expect(changeOf(card, 'paren')).toEqual({
        from: card.world.language.translate('assistant.card.empty'),
        to: 'softly',
      });
    });

    it('falls back to the id of a speaker that is not in the cast', async () => {
      const rows = [
        diffRow('changed', 'b1', 'Hello.', {
          segments: textSegments(['same', 'Hello.']),
          fields: [{ field: 'who', from: '', to: 'ghost' }],
        }),
      ];
      const card = await mountCard(
        scriptingAction('a-1', { diff: { stats: { added: 0, removed: 0, changed: 1 }, rows } }),
      );

      expect(changeOf(card, 'who')).toEqual({
        from: card.world.language.translate('assistant.card.empty'),
        to: 'ghost',
      });
    });

    it('lists no field changes for a block whose fields did not change', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      const lists = all(card.fixture, 'assistant-cards-scripting-action-fields');

      expect(lists).toHaveLength(1);
    });
  });

  describe('the decision', () => {
    it('hands an acceptance to the parent', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      await press(card.fixture, 'assistant-cards-action-accept');

      expect(card.answers).toEqual([{ decision: 'accept', note: '' }]);
    });

    it('hands a rejection with its reason to the parent', async () => {
      const card = await mountCard(scriptingAction('a-1'));

      await press(card.fixture, 'assistant-cards-action-reject');
      const field = find(card.fixture, 'assistant-cards-action-reason') as HTMLTextAreaElement;
      field.value = 'too wordy';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await flush(card.fixture);
      await press(card.fixture, 'assistant-cards-action-reject-send');

      expect(card.answers).toEqual([{ decision: 'reject', note: 'too wordy' }]);
    });

    it('collapses once the proposal has been answered', async () => {
      const card = await mountCard(scriptingAction('a-1', { status: 'accepted' }));

      expect(find(card.fixture, 'assistant-cards-diff')).toBeNull();
      expect(text(card.fixture, 'assistant-cards-action-status')).toBe(
        card.world.language.translate('assistant.card.status.accepted'),
      );
    });
  });
});
