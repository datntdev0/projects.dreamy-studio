import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  AssistantActionAnswer,
  AssistantLookbookAction,
  LookbookDiffRow,
} from '@services/models/assistant.models';
import { describe, expect, it } from 'vitest';

import { lookbookAction, textSegments } from '../../../testing/assistant-fixtures';
import { all, find, flush, press, text } from '../../../testing/dom';
import { FakeIpc } from '../../../testing/fake-ipc';
import { createTestWorld, TestWorld } from '../../../testing/world';
import { AssistantCardsLookbookAction } from './lookbook-action.component';

interface Card {
  answers: AssistantActionAnswer[];
  fixture: ComponentFixture<AssistantCardsLookbookAction>;
  world: TestWorld;
}

async function mountCard(action: AssistantLookbookAction): Promise<Card> {
  const world = createTestWorld(new FakeIpc());
  const fixture = TestBed.createComponent(AssistantCardsLookbookAction);
  fixture.componentRef.setInput('action', action);
  const answers: AssistantActionAnswer[] = [];
  fixture.componentInstance.answered.subscribe((answer) => answers.push(answer));
  await flush(fixture);
  return { answers, fixture, world };
}

function targets(card: Card): (string | undefined)[] {
  return all(card.fixture, 'assistant-cards-lookbook-action-target').map(
    (item) => item.dataset['target'],
  );
}

function sameRow(id: string): LookbookDiffRow {
  return {
    target: 'variant',
    id,
    name: `Variant ${id}`,
    op: 'same',
    segments: textSegments(['same', `Text ${id}`]),
  };
}

function articleLabel(card: Card): string | null {
  const article = find(card.fixture, 'assistant-cards-action-card');
  return article?.getAttribute('aria-label') ?? null;
}

describe('AssistantCardsLookbookAction', () => {
  it('names the kind of entry and the entry in the heading', async () => {
    const card = await mountCard(lookbookAction('a-1'));

    expect(text(card.fixture, 'assistant-cards-action-heading')).toBe(
      `${card.world.language.translate('assistant.card.lookbook.kind.character')} · Lin`,
    );
  });

  it('presents an edit of an existing entry', async () => {
    const card = await mountCard(lookbookAction('a-1'));

    expect(text(card.fixture, 'assistant-cards-action-eyebrow')).toContain(
      card.world.language.translate('assistant.card.lookbook.eyebrow'),
    );
    expect(articleLabel(card)).toBe(
      card.world.language.translate('assistant.card.lookbook.label', {
        kind: card.world.language.translate('assistant.card.lookbook.kind.character'),
        name: 'Lin',
      }),
    );
  });

  it('presents the creation of a new entry', async () => {
    const card = await mountCard(
      lookbookAction('a-1', {
        entryKind: 'location',
        entryName: 'Old Mill',
        incoming: {
          entry: { kind: 'location', name: 'Old Mill', kbId: null },
          description: 'A mill by the river.',
          variants: [],
          added: [],
        },
      }),
    );

    expect(text(card.fixture, 'assistant-cards-action-eyebrow')).toContain(
      card.world.language.translate('assistant.card.lookbook.eyebrowNew'),
    );
    expect(articleLabel(card)).toBe(
      card.world.language.translate('assistant.card.lookbook.labelNew', {
        kind: card.world.language.translate('assistant.card.lookbook.kind.location'),
        name: 'Old Mill',
      }),
    );
  });

  it('counts the descriptions that were added or changed and never removed ones', async () => {
    const base = lookbookAction('a-1');
    const card = await mountCard(
      lookbookAction('a-1', {
        diff: { ...base.diff, stats: { added: 2, removed: 4, changed: 1 } },
      }),
    );

    const stats = find(card.fixture, 'assistant-cards-action-stats');

    expect(
      Array.from(stats?.querySelectorAll('span') ?? [], (item) => item.textContent?.trim()),
    ).toEqual(['+2', '~1']);
  });

  describe('the diff', () => {
    it('shows the entry description first and then each variant by name', async () => {
      const card = await mountCard(lookbookAction('a-1'));

      expect(targets(card)).toEqual(['entry', 'variant', 'variant']);
      expect(text(card.fixture, 'assistant-cards-lookbook-action-target')).toContain(
        card.world.language.translate('lookbook.entry.description'),
      );
      expect(
        all(card.fixture, 'assistant-cards-lookbook-action-variant').map((item) =>
          item.textContent?.trim(),
        ),
      ).toEqual(['Winter coat', 'Festival']);
    });

    it('calls a variant of a character an outfit', async () => {
      const card = await mountCard(lookbookAction('a-1'));

      const rows = all(card.fixture, 'assistant-cards-lookbook-action-target');

      expect(rows[1].textContent).toContain(
        card.world.language.translate('lookbook.variant.character'),
      );
    });

    it('calls a variant of a place a variant', async () => {
      const card = await mountCard(lookbookAction('a-1', { entryKind: 'location' }));

      const rows = all(card.fixture, 'assistant-cards-lookbook-action-target');

      expect(rows[1].textContent).toContain(
        card.world.language.translate('lookbook.variant.location'),
      );
    });

    it('marks the words that were removed and added', async () => {
      const card = await mountCard(lookbookAction('a-1'));

      expect(text(card.fixture, 'assistant-cards-segments-del')).toBe('in grey');
      expect(
        all(card.fixture, 'assistant-cards-segments-ins').map((item) => item.textContent),
      ).toEqual(['in green', 'A heavy wool coat.']);
    });

    it('marks a description without text as empty', async () => {
      const card = await mountCard(lookbookAction('a-1'));

      expect(text(card.fixture, 'assistant-cards-lookbook-action-blank')).toBe(
        card.world.language.translate('assistant.card.empty'),
      );
    });

    it('keeps a single unchanged description inline', async () => {
      const rows = [sameRow('v-1'), { ...sameRow('v-2'), op: 'changed' as const }, sameRow('v-3')];
      const card = await mountCard(
        lookbookAction('a-1', {
          diff: { stats: { added: 0, removed: 0, changed: 1 }, rows },
        }),
      );

      expect(targets(card)).toHaveLength(3);
      expect(find(card.fixture, 'assistant-cards-diff-gap')).toBeNull();
      expect(find(card.fixture, 'assistant-cards-action-toggle')).toBeNull();
    });

    it('folds several unchanged descriptions into a gap and opens it on click', async () => {
      const rows = [
        sameRow('v-1'),
        sameRow('v-2'),
        sameRow('v-3'),
        { ...sameRow('v-4'), op: 'changed' as const },
      ];
      const card = await mountCard(
        lookbookAction('a-1', {
          diff: { stats: { added: 0, removed: 0, changed: 1 }, rows },
        }),
      );

      expect(text(card.fixture, 'assistant-cards-diff-gap')).toBe(
        card.world.language.translate('assistant.card.lookbook.gap', { count: 2 }),
      );
      await press(card.fixture, 'assistant-cards-diff-gap');

      expect(targets(card)).toHaveLength(4);
      expect(find(card.fixture, 'assistant-cards-diff-gap')).toBeNull();
    });
  });

  describe('the decision', () => {
    it('hands an acceptance to the parent', async () => {
      const card = await mountCard(lookbookAction('a-1'));

      await press(card.fixture, 'assistant-cards-action-accept');

      expect(card.answers).toEqual([{ decision: 'accept', note: '' }]);
    });

    it('says the lookbook was updated once accepted', async () => {
      const card = await mountCard(lookbookAction('a-1', { status: 'accepted' }));

      expect(text(card.fixture, 'assistant-cards-action-status')).toBe(
        card.world.language.translate('assistant.card.lookbook.accepted'),
      );
    });

    it('keeps the reason of a rejection on the card', async () => {
      const card = await mountCard(
        lookbookAction('a-1', { status: 'rejected', note: 'wrong cloak colour' }),
      );

      await press(card.fixture, 'assistant-cards-action-fold');

      expect(text(card.fixture, 'assistant-cards-action-note')).toContain('wrong cloak colour');
    });
  });
});
