import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { chaptersOf, ScriptBlock } from '@services/models/scripting.models';
import { CoreModule } from '@shared/core.module';

import { ScriptingLabels } from '../scripting.labels';
import { ScriptContext } from '../scripting.models';
import { ScriptingEditorBlock } from './block.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-page',
  host: { 'data-testid': 'scripting-editor-page', class: 'contents' },
  imports: [CoreModule, ScriptingEditorBlock],
  templateUrl: './page.component.html',
})
export class ScriptingEditorPage {
  protected readonly labels = inject(ScriptingLabels);

  readonly ctx = input.required<ScriptContext>();
  readonly blocks = computed(this.buildBlocks.bind(this));
  readonly heading = computed(this.buildHeading.bind(this));

  private buildBlocks(): ScriptBlock[] {
    return this.ctx().unit?.blocks ?? [];
  }

  private buildHeading(): string {
    const ctx = this.ctx();
    const unit = ctx.unit;
    if (!unit) {
      return '';
    }
    const base = this.labels.unitNumber(ctx.config, unit.no);
    return ctx.config.ranges ? `${base} · ${this.labels.chapterLabel(chaptersOf(unit))}` : base;
  }
}
