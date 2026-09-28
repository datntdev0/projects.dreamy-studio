import { OntologyPredicateView, OntologyRuleView } from '@services/models/novel.models';
import { OntologyTypeView, OntologyView, Severity } from '@services/models/novel.models';

const YAML = 'version: 1  # entity_types, scalars, relationships, rules (mock)';

function entityType(key: string, properties: string[] = [], abstract = false): OntologyTypeView {
  return { key, abstract, properties };
}

function scalar(key: string, domain: string[], limit = false): OntologyPredicateView {
  return { key, kind: 'scalar', domain, range: [], limit };
}

function relationship(
  key: string,
  domain: string[],
  range: string[],
  limit = false,
): OntologyPredicateView {
  return { key, kind: 'relationship', domain, range, limit };
}

function rule(id: string, severity: Severity): OntologyRuleView {
  return { id, severity };
}

export const ONTOLOGY_VIEW: OntologyView = {
  version: 1,
  yaml: YAML,
  types: [
    entityType('character', [], true),
    entityType('persona', ['titles', 'aliases']),
    entityType('location'),
    entityType('organization'),
    entityType('artifact'),
    entityType('skill'),
    entityType('term'),
    entityType('event'),
  ],
  predicates: [
    scalar('gender', ['persona'], true),
    scalar('age', ['persona'], true),
    scalar('appearance', ['persona', 'location', 'artifact']),
    scalar('occupation', ['persona']),
    scalar('vital_status', ['persona'], true),
    scalar('founded_at', ['organization'], true),
    scalar('occurred_at', ['event'], true),
    scalar('meaning', ['term', 'skill', 'artifact'], true),
    relationship('persona_of', ['persona'], ['character']),
    relationship('kin_of', ['persona'], ['persona']),
    relationship('ally_of', ['persona'], ['persona']),
    relationship('enemy_of', ['persona'], ['persona']),
    relationship('mentor_of', ['persona'], ['persona']),
    relationship('member_of', ['persona'], ['organization']),
    relationship('leader_of', ['persona'], ['organization'], true),
    relationship('resides_at', ['persona'], ['location']),
    relationship('owns', ['persona', 'organization'], ['artifact']),
    relationship('has_skill', ['persona'], ['skill']),
    relationship('participates_in', ['persona', 'organization'], ['event']),
    relationship('occurs_at', ['event'], ['location']),
    relationship('located_in', ['location', 'organization'], ['location']),
    relationship('created_by', ['artifact'], ['persona']),
  ],
  rules: [
    rule('character_predicate', 'error'),
    rule('persona_link', 'error'),
    rule('relation_signature', 'error'),
    rule('dangling_ref', 'error'),
    rule('relation_unique', 'warning'),
    rule('entity_duplicate', 'warning'),
    rule('evidence', 'warning'),
    rule('source_stale', 'warning'),
  ],
};
