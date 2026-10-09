import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, contentChild, input, output } from '@angular/core';
import { TemplateRef } from '@angular/core';
import { Icon } from '@components/icon';
import { ScriptingDiffOp } from '@services/models/assistant.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { DiffEntry, DiffRowLike } from '../assistant.cards.models';
import { DIFF_MARKS } from '../assistant.cards.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-cards-diff',
  imports: [Icon, CoreModule, NgTemplateOutlet],
  templateUrl: './diff.component.html',
  host: { 'data-testid': 'assistant-cards-diff', class: 'contents' },
})
export class AssistantCardsDiff {
  readonly entries = input.required<DiffEntry<DiffRowLike>[]>();
  readonly gapKey = input.required<LanguageKey>();
  readonly expandToggled = output();
  readonly row = contentChild.required(TemplateRef);

  mark(op: ScriptingDiffOp): string {
    return DIFF_MARKS[op];
  }
}
