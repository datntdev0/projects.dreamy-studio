import { CastMember, castUsage, Script } from '@services/models/scripting.models';
import { LanguageKey } from '@shared/language/language.models';

export interface CastRow {
  member: CastMember;
  used: number;
  editable: boolean;
  removable: boolean;
  deleteKey: LanguageKey;
}

function deleteKeyOf(member: CastMember, used: number): LanguageKey {
  if (member.kind === 'narrator') {
    return 'scripting.inspector.cast.deleteNarrator';
  }
  return used > 0 ? 'common.inUse' : 'common.delete';
}

function castRowOf(script: Script, member: CastMember): CastRow {
  const used = castUsage(script, member.id);
  const editable = member.kind !== 'narrator';
  return {
    member,
    used,
    editable,
    removable: editable && used === 0,
    deleteKey: deleteKeyOf(member, used),
  };
}

export function castRowsOf(cast: CastMember[], script: Script): CastRow[] {
  return cast.map(castRowOf.bind(null, script));
}
