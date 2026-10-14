import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AssistantActionAnswer } from '@services/models/assistant.models';
import { describe, expect, it } from 'vitest';

import { find, flush, press, text } from '../../../testing/dom';
import { FakeIpc } from '../../../testing/fake-ipc';
import { createTestWorld, TestWorld } from '../../../testing/world';
import { SCRIPTING_STAT_KEYS } from '../assistant.cards.rules';
import { AssistantCardsAction } from './action.component';

interface Card {
  answers: AssistantActionAnswer[];
  fixture: ComponentFixture<AssistantCardsAction>;
  toggles: number[];
  world: TestWorld;
}

const REASON = 'assistant-cards-action-reason';

const REJECT = 'assistant-cards-action-reject';

const SEND = 'assistant-cards-action-reject-send';

const FOLD = 'assistant-cards-action-fold';

function mountCard(inputs: Record<string, unknown> = {}): Card {
  const world = createTestWorld(new FakeIpc());
  const fixture = TestBed.createComponent(AssistantCardsAction);
  const values: Record<string, unknown> = {
    status: 'pending',
    createdAt: '2026-12-02T10:00:00Z',
    icon: 'pen',
    eyebrow: 'assistant.card.scripting.eyebrow',
    heading: 'Chapter 01 · The Road',
    label: 'Proposed edit',
    summary: 'Tighten the opening.',
    stats: { added: 2, removed: 0, changed: 1 },
    statKeys: SCRIPTING_STAT_KEYS,
    ...inputs,
  };
  for (const [name, value] of Object.entries(values)) {
    fixture.componentRef.setInput(name, value);
  }
  const answers: AssistantActionAnswer[] = [];
  const toggles: number[] = [];
  fixture.componentInstance.answered.subscribe((answer) => answers.push(answer));
  fixture.componentInstance.expandToggled.subscribe(() => toggles.push(1));
  return { answers, fixture, toggles, world };
}

async function writeReason(card: Card, reason: string): Promise<void> {
  const field = find(card.fixture, REASON) as HTMLTextAreaElement;
  field.value = reason;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await flush(card.fixture);
}

async function render(card: Card): Promise<Card> {
  await flush(card.fixture);
  return card;
}

describe('AssistantCardsAction', () => {
  describe('a pending proposal', () => {
    it('shows the heading, the summary and the waiting status', async () => {
      const card = await render(mountCard());

      expect(text(card.fixture, 'assistant-cards-action-heading')).toBe('Chapter 01 · The Road');
      expect(text(card.fixture, 'assistant-cards-action-summary')).toBe('Tighten the opening.');
      expect(text(card.fixture, 'assistant-cards-action-status')).toBe(
        card.world.language.translate('assistant.card.status.pending'),
      );
      expect(text(card.fixture, 'assistant-cards-action-eyebrow')).toContain(
        card.world.language.translate('assistant.card.scripting.eyebrow'),
      );
      expect(find(card.fixture, FOLD)).toBeNull();
      expect(find(card.fixture, 'assistant-cards-action-accept')).not.toBeNull();
      expect(find(card.fixture, REJECT)).not.toBeNull();
    });

    it('lists only the changes that happened', async () => {
      const card = await render(mountCard());

      const stats = find(card.fixture, 'assistant-cards-action-stats');

      expect(
        Array.from(stats?.querySelectorAll('span') ?? [], (item) => item.textContent?.trim()),
      ).toEqual(['+2', '~1']);
    });

    it('omits the summary when there is none', async () => {
      const card = await render(mountCard({ summary: '' }));

      expect(find(card.fixture, 'assistant-cards-action-summary')).toBeNull();
    });

    it('accepts with an empty note', async () => {
      const card = await render(mountCard());

      await press(card.fixture, 'assistant-cards-action-accept');

      expect(card.answers).toEqual([{ decision: 'accept', note: '' }]);
    });

    it('asks for a reason before rejecting and sends it trimmed', async () => {
      const card = await render(mountCard());

      await press(card.fixture, REJECT);
      expect(find(card.fixture, 'assistant-cards-action-reject-form')).not.toBeNull();
      expect(find(card.fixture, 'assistant-cards-action-accept')).toBeNull();
      await writeReason(card, '  too wordy  ');
      await press(card.fixture, SEND);

      expect(card.answers).toEqual([{ decision: 'reject', note: 'too wordy' }]);
      expect(find(card.fixture, 'assistant-cards-action-reject-form')).toBeNull();
    });

    it('rejects without a reason', async () => {
      const card = await render(mountCard());

      await press(card.fixture, REJECT);
      await press(card.fixture, SEND);

      expect(card.answers).toEqual([{ decision: 'reject', note: '' }]);
    });

    it('drops the typed reason when the rejection is cancelled', async () => {
      const card = await render(mountCard());
      await press(card.fixture, REJECT);
      await writeReason(card, 'too wordy');

      await press(card.fixture, 'assistant-cards-action-reject-cancel');
      await press(card.fixture, REJECT);

      expect(card.answers).toEqual([]);
      expect((find(card.fixture, REASON) as HTMLTextAreaElement).value).toBe('');
    });
  });

  describe('an answered proposal', () => {
    it('collapses an accepted proposal and offers to open it', async () => {
      const card = await render(mountCard({ status: 'accepted' }));

      expect(find(card.fixture, 'assistant-cards-action-summary')).toBeNull();
      expect(find(card.fixture, 'assistant-cards-action-accept')).toBeNull();
      expect(find(card.fixture, REJECT)).toBeNull();
      expect(text(card.fixture, 'assistant-cards-action-status')).toBe(
        card.world.language.translate('assistant.card.status.accepted'),
      );

      await press(card.fixture, FOLD);
      expect(find(card.fixture, 'assistant-cards-action-summary')).not.toBeNull();

      await press(card.fixture, FOLD);
      expect(find(card.fixture, 'assistant-cards-action-summary')).toBeNull();
    });

    it('uses the applied wording of the kind of proposal', async () => {
      const card = await render(
        mountCard({ status: 'accepted', acceptedKey: 'assistant.card.lookbook.accepted' }),
      );

      expect(text(card.fixture, 'assistant-cards-action-status')).toBe(
        card.world.language.translate('assistant.card.lookbook.accepted'),
      );
    });

    it('shows the rejection reason only once the card is opened', async () => {
      const card = await render(mountCard({ status: 'rejected', note: 'too wordy' }));

      expect(find(card.fixture, 'assistant-cards-action-note')).toBeNull();
      await press(card.fixture, FOLD);

      expect(text(card.fixture, 'assistant-cards-action-note')).toContain('too wordy');
      expect(text(card.fixture, 'assistant-cards-action-status')).toBe(
        card.world.language.translate('assistant.card.status.rejected'),
      );
    });

    it('shows no reason block for a rejection without a note', async () => {
      const card = await render(mountCard({ status: 'rejected', note: null }));

      await press(card.fixture, FOLD);

      expect(find(card.fixture, 'assistant-cards-action-note')).toBeNull();
    });
  });

  describe('expanding the diff', () => {
    it('has no toggle when the diff cannot be expanded', async () => {
      const card = await render(mountCard());

      expect(find(card.fixture, 'assistant-cards-action-toggle')).toBeNull();
    });

    it('offers the toggle when the diff can be expanded', async () => {
      const card = await render(mountCard({ collapsible: true }));

      expect(find(card.fixture, 'assistant-cards-action-toggle')).not.toBeNull();
    });

    it('names the toggle after the next state and reports clicks', async () => {
      const card = await render(mountCard({ collapsible: true }));

      expect(text(card.fixture, 'assistant-cards-action-toggle')).toBe(
        card.world.language.translate('assistant.card.expand'),
      );
      await press(card.fixture, 'assistant-cards-action-toggle');
      expect(card.toggles).toHaveLength(1);

      card.fixture.componentRef.setInput('expanded', true);
      await flush(card.fixture);
      expect(text(card.fixture, 'assistant-cards-action-toggle')).toBe(
        card.world.language.translate('assistant.card.collapse'),
      );
    });

    it('hides the toggle while the card is collapsed', async () => {
      const card = await render(mountCard({ status: 'accepted', collapsible: true }));

      expect(find(card.fixture, 'assistant-cards-action-toggle')).toBeNull();
    });
  });
});
