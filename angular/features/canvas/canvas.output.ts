import { LanguageKey } from '@shared/language/language.models';

import { FLOW_ENGINE, GPT_ENGINE } from './canvas.defs';
import { CanvasNodeOutput, CanvasResult, CanvasResultSource, CanvasValue } from './canvas.models';

export const CANVAS_MEDIA_SCHEME = 'dreamy-canvas';

const FLOW_PROJECT_URL = 'https://flow.google.com/project/';

export interface CanvasEngineLabels {
  badge: LanguageKey;
  title: LanguageKey;
  name: LanguageKey;
}

const REMOTE_ENGINE_LABELS: Record<string, CanvasEngineLabels> = {
  [FLOW_ENGINE]: {
    badge: 'canvas.engine.flow.badge',
    title: 'canvas.engine.flow.title',
    name: 'canvas.engine.flow.name',
  },
  [GPT_ENGINE]: {
    badge: 'canvas.engine.gpt.badge',
    title: 'canvas.engine.gpt.title',
    name: 'canvas.engine.gpt.name',
  },
};

function dimensionsOf(output: CanvasNodeOutput): string | null {
  return output.width > 0 && output.height > 0 ? `${output.width}×${output.height}` : null;
}

function captionOf(output: CanvasNodeOutput): string | undefined {
  const parts = [dimensionsOf(output), output.meta?.model, output.meta?.aspect];
  const caption = parts.filter((part) => !!part).join(' · ');
  return caption || undefined;
}

export function resultOfOutput(
  output: CanvasNodeOutput | null | undefined,
  urlOf: (path: string) => string,
): CanvasResult | null {
  if (!output?.image) {
    return null;
  }
  return {
    image: urlOf(output.image),
    width: output.width,
    height: output.height,
    meta: captionOf(output),
    source: output.meta ?? undefined,
  };
}

export function isFlowSource(source: CanvasResultSource | undefined): boolean {
  return source?.engine === FLOW_ENGINE;
}

export function flowProjectUrl(source: CanvasResultSource): string | null {
  return source.flowProjectId ? `${FLOW_PROJECT_URL}${source.flowProjectId}` : null;
}

export function remoteEngineLabels(engine: CanvasValue | undefined): CanvasEngineLabels | null {
  return REMOTE_ENGINE_LABELS[String(engine)] ?? null;
}
