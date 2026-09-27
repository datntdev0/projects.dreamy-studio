import { LanguageKey } from '@shared/language/language.models';

import { SegmentRow } from '../audiobook.models';
import { isInProgress } from '../audiobook.rules';

export type SegmentActionKind = 'regen' | 'edit';

export interface SegmentAction {
  kind: SegmentActionKind;
  icon: string;
  labelKey: LanguageKey;
  disabled: boolean;
}

export function segmentActions(row: SegmentRow): SegmentAction[] {
  const running = isInProgress(row.state);
  return [
    {
      kind: 'regen',
      icon: 'refresh',
      labelKey: 'common.regenerate',
      disabled: running,
    },
    {
      kind: 'edit',
      icon: 'pen',
      labelKey: 'audiobook.editor.seg.edit',
      disabled: false,
    },
  ];
}
