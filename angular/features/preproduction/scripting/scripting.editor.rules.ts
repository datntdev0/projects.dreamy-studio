import { CastMember, castUsage, Script } from '@services/models/scripting.models';
import { ScriptBlock, ScriptUnit } from '@services/models/scripting.models';
import { LanguageKey } from '@shared/language/language.models';

export interface CastRow {
  member: CastMember;
  used: number;
  manual: boolean;
  removable: boolean;
  deleteKey: LanguageKey;
}

function deleteKeyOf(member: CastMember, used: number): LanguageKey {
  if (member.kind === 'kb') {
    return 'scripting.inspector.cast.deleteKb';
  }
  if (member.kind === 'narrator') {
    return 'scripting.inspector.cast.deleteNarrator';
  }
  return used > 0 ? 'common.inUse' : 'common.delete';
}

export function castRowsOf(cast: CastMember[], script: Script): CastRow[] {
  return cast.map((member) => {
    const used = castUsage(script, member.id);
    const manual = member.kind === 'extra';
    return {
      member,
      used,
      manual,
      removable: manual && used === 0,
      deleteKey: deleteKeyOf(member, used),
    };
  });
}

export interface SceneRow {
  unit: ScriptUnit;
  block: ScriptBlock;
  no: number;
}

export function sceneRowsOf(script: Script): SceneRow[] {
  const rows: SceneRow[] = [];
  for (const unit of script.units) {
    for (const block of unit.blocks ?? []) {
      if (block.type === 'scene') {
        rows.push({ unit, block, no: rows.length + 1 });
      }
    }
  }
  return rows;
}
