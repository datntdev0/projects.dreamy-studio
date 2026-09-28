import { KnowledgeEntity, KnowledgeFact } from '@services/models/novel.models';
import { KnowledgeItem, NovelKnowledge } from '@services/models/novel.models';

import { KbSubject, LookbookKind } from './lookbook.models';

const PERSONA_OF = 'persona_of';
const APPEARANCE = 'appearance';
const LOOKBOOK_KINDS: LookbookKind[] = ['character', 'location', 'artifact'];

function isEntity(item: KnowledgeItem): item is KnowledgeEntity {
  return item.kind === 'entity';
}

function isFact(item: KnowledgeItem): item is KnowledgeFact {
  return item.kind === 'fact';
}

function isLookbookKind(type: string): type is LookbookKind {
  return (LOOKBOOK_KINDS as string[]).includes(type);
}

function subjectIdsOf(facts: KnowledgeFact[], entity: KnowledgeEntity): Set<string> {
  const personas = facts.filter((fact) => fact.pred === PERSONA_OF && fact.object === entity.id);
  return new Set([entity.id, ...personas.map((fact) => fact.subject)]);
}

function looksOf(facts: KnowledgeFact[], ids: Set<string>): string[] {
  const quotes = facts
    .filter((fact) => fact.pred === APPEARANCE && ids.has(fact.subject))
    .flatMap((fact) => fact.ev.map((evidence) => evidence.q.trim()))
    .filter(Boolean);
  return [...new Set(quotes)];
}

function subjectOf(facts: KnowledgeFact[], entity: KnowledgeEntity): KbSubject {
  return {
    kbId: entity.id,
    kind: entity.type as LookbookKind,
    name: entity.name,
    looks: looksOf(facts, subjectIdsOf(facts, entity)),
  };
}

export function knowledgeSubjects(knowledge: NovelKnowledge): KbSubject[] {
  const facts = knowledge.items.filter(isFact);
  return knowledge.items
    .filter(isEntity)
    .filter((entity) => isLookbookKind(entity.type))
    .map(subjectOf.bind(null, facts));
}

export function lookText(subject: KbSubject): string {
  return subject.looks.join('\n');
}
