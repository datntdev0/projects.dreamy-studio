import { CloudServiceKind } from '@services/models/integration.models';
import { LanguageKey } from '@shared/language/language.models';

export const CLOUD_NOTE_KEYS: Record<CloudServiceKind, Record<string, LanguageKey>> = {
  speech: {
    elevenlabs: 'settings.cloud.note.speech.elevenlabs',
    'edge-read-aloud': 'settings.cloud.note.speech.edgeReadAloud',
  },
  image: { elevenlabs: 'settings.cloud.note.image.elevenlabs' },
};

export const CLOUD_DISABLED_ACCOUNTS: Record<CloudServiceKind, string[]> = {
  speech: [],
  image: ['elevenlabs'],
};

export const DEFAULT_IMAGE_AGENT = 'codex';
