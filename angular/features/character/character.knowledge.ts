import { kbSnapshotOf } from '@features/scripting/scripting.knowledge';
import { KnowledgeEntity, KnowledgeFact, KnowledgeItem } from '@services/models/novel.models';
import { NovelKnowledge } from '@services/models/novel.models';

import { KbCandidate, KbLookFact } from './character.models';

const CHARACTER_TYPE = 'character';
const PERSONA_PRED = 'persona_of';
const LOOK_PREDS = ['appearance', 'age'];
const PROFILE_PREDS = ['gender', 'age', 'occupation', 'appearance'];
const TRAILING_STOP = /[.。\s]+$/;

function isCharacter(item: KnowledgeItem): item is KnowledgeEntity {
  return item.kind === 'entity' && item.type === CHARACTER_TYPE;
}

function isFact(item: KnowledgeItem): item is KnowledgeFact {
  return item.kind === 'fact';
}

function chaptersOf(entity: KnowledgeEntity): number[] {
  return [...new Set(entity.ev.map((evidence) => evidence.chapter))].sort((a, b) => a - b);
}

function subjectsOf(facts: KnowledgeFact[], id: string): Set<string> {
  const personas = facts.filter((fact) => fact.pred === PERSONA_PRED && fact.object === id);
  return new Set([id, ...personas.map((fact) => fact.subject)]);
}

function lookFactOf(fact: KnowledgeFact): KbLookFact {
  return { id: fact.id, pred: fact.pred, quotes: fact.ev.map((evidence) => evidence.q) };
}

function lookFactsOf(facts: KnowledgeFact[], id: string): KbLookFact[] {
  const subjects = subjectsOf(facts, id);
  return facts
    .filter((fact) => PROFILE_PREDS.includes(fact.pred) && subjects.has(fact.subject))
    .map(lookFactOf);
}

function candidateOf(facts: KnowledgeFact[], entity: KnowledgeEntity): KbCandidate {
  return {
    kbId: entity.id,
    name: entity.name,
    titles: entity.titles,
    aliases: entity.aliases,
    chapters: chaptersOf(entity),
    evidence: entity.ev.length,
    looks: lookFactsOf(facts, entity.id),
  };
}

export function knowledgeCandidates(knowledge: NovelKnowledge): KbCandidate[] {
  const ids = new Set(kbSnapshotOf(knowledge).characters.map((character) => character.id));
  const facts = knowledge.items.filter(isFact);
  return knowledge.items
    .filter(isCharacter)
    .filter((entity) => ids.has(entity.id))
    .map(candidateOf.bind(null, facts));
}

function quotesOf(looks: KbLookFact[], pred: string): string[] {
  return looks
    .filter((fact) => fact.pred === pred)
    .flatMap((fact) => fact.quotes)
    .map((quote) => quote.trim().replace(TRAILING_STOP, ''))
    .filter(Boolean);
}

export function predText(looks: KbLookFact[], pred: string): string {
  return [...new Set(quotesOf(looks, pred))].join('; ');
}

export function lookText(looks: KbLookFact[]): string {
  const quotes = LOOK_PREDS.flatMap(quotesOf.bind(null, looks));
  return [...new Set(quotes)].map((quote) => `${quote}.`).join(' ');
}
