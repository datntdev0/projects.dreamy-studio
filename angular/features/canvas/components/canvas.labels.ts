import { LanguageKey } from '@shared/language/language.models';

import { CanvasNodeStatus } from '../canvas.models';

export interface TagStyle {
  key: LanguageKey;
  classes: string;
}

export const DISABLED_TAG: TagStyle = { key: 'canvas.status.disabled', classes: 'nd-tag' };

export const STATUS_TAGS: Partial<Record<CanvasNodeStatus, TagStyle>> = {
  queued: { key: 'canvas.status.queued', classes: 'nd-tag' },
  cached: { key: 'canvas.status.cached', classes: 'nd-tag is-ok' },
  error: { key: 'canvas.status.error', classes: 'nd-tag is-err' },
};

export function languageKey(key: string): LanguageKey {
  return key as LanguageKey;
}
