import { ScriptingDiffRow } from '@services/models/assistant.models';
import { LanguageKey } from '@shared/language/language.models';

export interface ScriptingRowEntry {
  kind: 'row';
  key: string;
  row: ScriptingDiffRow;
}

export interface ScriptingGapEntry {
  kind: 'gap';
  key: string;
  count: number;
}

export type ScriptingDiffEntry = ScriptingRowEntry | ScriptingGapEntry;

export interface ActionStatusView {
  icon: string;
  key: LanguageKey;
}
