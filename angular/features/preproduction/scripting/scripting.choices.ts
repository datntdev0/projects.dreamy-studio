import { inject, Injectable } from '@angular/core';
import { LayoutService } from '@layout/layout.service';
import { AssistantContextService } from '@services/assistant-context.service';
import { projectScope } from '@services/models/assistant.models';
import { ScriptConfig } from '@services/models/scripting.models';
import { LanguageKey } from '@shared/language/language.models';

import { ScriptingDialogsService } from './scripting.dialogs.service';
import { ScriptingService } from './scripting.service';

export type ScriptingChoiceKind = 'ai' | 'default' | 'start';

export interface ScriptingChoice {
  kind: ScriptingChoiceKind;
  icon: string;
  titleKey: LanguageKey;
  detailKey: LanguageKey;
  testId: string;
}

export const AI_CHOICE: ScriptingChoice = {
  kind: 'ai',
  icon: 'spark',
  titleKey: 'scripting.editor.empty.ai',
  detailKey: 'scripting.editor.empty.ai.detail',
  testId: 'sc-empty-ai-btn',
};

export const DEFAULT_CHOICE: ScriptingChoice = {
  kind: 'default',
  icon: 'refresh',
  titleKey: 'scripting.editor.empty.default',
  detailKey: 'scripting.editor.empty.default.detail',
  testId: 'sc-empty-default-btn',
};

export const START_CHOICE: ScriptingChoice = {
  kind: 'start',
  icon: 'pen',
  titleKey: 'scripting.editor.empty.start',
  detailKey: 'scripting.editor.empty.start.detail',
  testId: 'sc-empty-start-btn',
};

export const REWRITE_CHOICE: ScriptingChoice = {
  ...START_CHOICE,
  titleKey: 'scripting.editor.empty.meta.rewrite',
  detailKey: 'scripting.editor.empty.meta.detail',
};

export const DRAFT_AI_CHOICE: ScriptingChoice = {
  ...AI_CHOICE,
  detailKey: 'scripting.editor.empty.ai.draft',
};

export const BLANK_AI_CHOICE: ScriptingChoice = {
  ...AI_CHOICE,
  detailKey: 'scripting.dialog.reset.ai.detail',
};

export const BLANK_START_CHOICE: ScriptingChoice = {
  ...START_CHOICE,
  detailKey: 'scripting.dialog.reset.start.detail',
};

export const ALL_CHOICES: ScriptingChoice[] = [AI_CHOICE, DEFAULT_CHOICE, START_CHOICE];

export const BLANK_CHOICES: ScriptingChoice[] = [BLANK_AI_CHOICE, BLANK_START_CHOICE];

export function isSourced(config: ScriptConfig): boolean {
  return config.preset === 'audiobook';
}

export function resetChoicesOf(config: ScriptConfig): ScriptingChoice[] {
  return isSourced(config) ? ALL_CHOICES : BLANK_CHOICES;
}

export function needsSource(kind: ScriptingChoiceKind, config: ScriptConfig): boolean {
  return isSourced(config) && kind !== 'start';
}

export function defaultChoiceKind(config: ScriptConfig, hasSource: boolean): ScriptingChoiceKind {
  return isSourced(config) && hasSource ? 'default' : 'start';
}

@Injectable({ providedIn: 'root' })
export class ScriptingChoiceRunner {
  private readonly scripting = inject(ScriptingService);
  private readonly dialogs = inject(ScriptingDialogsService);
  private readonly layout = inject(LayoutService);
  private readonly assistant = inject(AssistantContextService);

  run(projectId: number, kind: ScriptingChoiceKind): void {
    if (kind === 'ai') {
      this.layout.openAssistant();
      this.assistant.startWith(projectScope(projectId));
      return;
    }
    if (kind === 'default') {
      this.dialogs.openDefault(projectId);
      return;
    }
    this.scripting.startWriting(projectId);
  }
}
