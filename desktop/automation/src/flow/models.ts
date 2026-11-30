export const MODEL_KEYS = ['nb-2.1', 'nb-pro', 'nb-2-lite'] as const;
export const ASPECTS = ['16:9', '4:3', '1:1', '3:4', '9:16'] as const;

export type ModelKey = (typeof MODEL_KEYS)[number];
export type Aspect = (typeof ASPECTS)[number];

const MODEL_LABELS: Record<ModelKey, string> = {
  'nb-2.1': '🍌 Nano Banana 2.1',
  'nb-pro': '🍌 Nano Banana Pro',
  'nb-2-lite': '🍌 Nano Banana 2 Lite',
};

export function modelLabel(model: ModelKey): string {
  return MODEL_LABELS[model];
}
