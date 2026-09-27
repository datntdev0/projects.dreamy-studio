import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CoreModule } from '@shared/core.module';

import { ScriptingLabels } from '../scripting.labels';
import { ScriptContext } from '../scripting.models';
import { ScriptingService } from '../scripting.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-inspector-unit',
  host: { 'data-testid': 'scripting-editor-inspector-unit', class: 'contents' },
  imports: [CoreModule],
  templateUrl: './inspector-unit.component.html',
})
export class ScriptingEditorInspectorUnit {
  private readonly scripting = inject(ScriptingService);
  protected readonly labels = inject(ScriptingLabels);

  readonly ctx = input.required<ScriptContext>();
  readonly unitName = computed(this.buildUnitName.bind(this));
  readonly unitLower = computed(this.buildUnitLower.bind(this));

  setTitle(event: Event): void {
    const field = event.target as HTMLInputElement;
    field.value = field.value.trim();
    this.scripting.setUnitTitle(this.ctx().projectId, field.value);
  }

  setChapter(event: Event, index: 0 | 1): void {
    const field = event.target as HTMLInputElement;
    const projectId = this.ctx().projectId;
    this.scripting.setUnitChapter(projectId, index, parseInt(field.value, 10));
    field.value = String(this.scripting.contextOf(projectId)?.unit?.chs?.[index] ?? '');
  }

  private buildUnitName(): string {
    const ctx = this.ctx();
    return this.labels.unitNumber(ctx.config, ctx.unit?.no ?? 0);
  }

  private buildUnitLower(): string {
    return this.labels.unitLower(this.ctx().config);
  }
}
