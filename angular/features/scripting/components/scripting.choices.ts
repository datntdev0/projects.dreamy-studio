import { inject, Injectable } from '@angular/core';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { ScriptingDialogsService } from '../scripting.dialogs.service';
import { ScriptingService } from '../scripting.service';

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

export const ALL_CHOICES: ScriptingChoice[] = [AI_CHOICE, DEFAULT_CHOICE, START_CHOICE];

export function needsSource(kind: ScriptingChoiceKind): boolean {
  return kind !== 'start';
}

@Injectable({ providedIn: 'root' })
export class ScriptingChoiceRunner {
  private readonly scripting = inject(ScriptingService);
  private readonly dialogs = inject(ScriptingDialogsService);
  private readonly toasts = inject(ToastService);
  private readonly languageService = inject(LanguageService);

  run(projectId: number, kind: ScriptingChoiceKind): void {
    if (kind === 'ai') {
      this.toasts.show(this.languageService.translate('scripting.editor.empty.ai.soon'), 'info');
      return;
    }
    if (kind === 'default') {
      this.dialogs.openDefault(projectId);
      return;
    }
    this.scripting.startWriting(projectId);
  }
}
