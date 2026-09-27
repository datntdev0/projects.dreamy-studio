import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { AI_CHOICE, DEFAULT_CHOICE, DRAFT_AI_CHOICE, isSourced } from '../scripting.choices';
import { REWRITE_CHOICE, START_CHOICE } from '../scripting.choices';
import { ScriptingChoice, ScriptingChoiceRunner } from '../scripting.choices';
import { formatCount, ScriptingLabels } from '../scripting.labels';
import { ScriptContext, SourceParagraph } from '../scripting.models';

export type EmptyVariant = 'meta' | 'default' | 'film' | 'scratch';

const PREVIEW_PARAGRAPHS = 3;

const VARIANT_CHOICES: Record<EmptyVariant, ScriptingChoice[]> = {
  meta: [REWRITE_CHOICE],
  default: [DEFAULT_CHOICE, START_CHOICE],
  film: [START_CHOICE],
  scratch: [START_CHOICE],
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-empty',
  host: { 'data-testid': 'scripting-editor-empty', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './empty.component.html',
})
export class ScriptingEditorEmpty {
  protected readonly labels = inject(ScriptingLabels);
  private readonly runner = inject(ScriptingChoiceRunner);

  readonly ctx = input.required<ScriptContext>();
  readonly variant = computed(this.buildVariant.bind(this));
  readonly choices = computed(this.buildChoices.bind(this));
  readonly unit = computed(this.buildUnit.bind(this));
  readonly unitLower = computed(this.buildUnitLower.bind(this));
  readonly words = computed(this.buildWords.bind(this));
  readonly paragraphs = computed(this.buildParagraphs.bind(this));
  readonly preview = computed(this.buildPreview.bind(this));
  readonly moreParagraphs = computed(this.buildMoreParagraphs.bind(this));

  run(choice: ScriptingChoice): void {
    this.runner.run(this.ctx().projectId, choice.kind);
  }

  private buildVariant(): EmptyVariant {
    const ctx = this.ctx();
    if (ctx.unit?.meta) {
      return 'meta';
    }
    if (ctx.hasDefault) {
      return 'default';
    }
    return ctx.config.ranges ? 'film' : 'scratch';
  }

  private buildChoices(): ScriptingChoice[] {
    const fromSource = isSourced(this.ctx().config) && this.paragraphs().length > 0;
    return [fromSource ? AI_CHOICE : DRAFT_AI_CHOICE, ...VARIANT_CHOICES[this.variant()]];
  }

  private buildUnit(): string {
    return this.labels.unit(this.ctx().config);
  }

  private buildUnitLower(): string {
    return this.labels.unitLower(this.ctx().config);
  }

  private buildWords(): string {
    return formatCount(this.ctx().unit?.meta?.words ?? 0);
  }

  private buildParagraphs(): SourceParagraph[] {
    return this.ctx().source?.list ?? [];
  }

  private buildPreview(): SourceParagraph[] {
    return this.paragraphs().slice(0, PREVIEW_PARAGRAPHS);
  }

  private buildMoreParagraphs(): number {
    return Math.max(0, this.paragraphs().length - PREVIEW_PARAGRAPHS);
  }
}
