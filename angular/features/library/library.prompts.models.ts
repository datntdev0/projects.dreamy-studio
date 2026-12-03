import { PromptKind } from '@services/models/library.models';

export const PROMPT_KINDS: PromptKind[] = ['image', 'video', 'voice', 'general'];
export const PROMPT_MAX_BYTES = 256 * 1024;
export const PROMPT_NAME_MAX = 120;
export const PROMPT_EXCERPT = 180;
