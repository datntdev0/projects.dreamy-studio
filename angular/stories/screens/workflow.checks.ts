import { WorkflowCheck, WorkflowCheckLayer, WorkflowIssue } from '@services/models/workflow.models';
import { WorkflowStepId } from '@services/models/workflow.models';

const VERIFY_LAYERS: Record<WorkflowStepId, WorkflowCheckLayer[]> = {
  script: ['code', 'llm'],
  voices: ['code'],
  audio: ['code'],
  lookbookDescription: ['code', 'llm'],
  lookbookVisual: ['code', 'vision'],
  beats: ['code', 'llm'],
  images: ['code', 'vision'],
  timeline: ['code'],
};

export function check(
  layer: WorkflowCheckLayer,
  pass: boolean,
  score: number | null = null,
  issues: WorkflowIssue[] = [],
): WorkflowCheck {
  return { layer, pass, score, issues };
}

export function issue(target: string | null, message: string): WorkflowIssue {
  return { code: 'mock', message, target };
}

export function passedChecks(step: WorkflowStepId, seq: number): WorkflowCheck[] {
  return VERIFY_LAYERS[step].map(passedLayer.bind(null, seq));
}

function passedLayer(seq: number, layer: WorkflowCheckLayer): WorkflowCheck {
  return check(layer, true, layer === 'code' ? null : 0.82 + ((seq * 7) % 15) / 100);
}

export function codeOnlyChecks(): WorkflowCheck[] {
  return [check('code', true)];
}
