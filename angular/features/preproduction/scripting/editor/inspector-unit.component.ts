import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { ScriptingConfirmService } from '../scripting.confirm.service';
import { ScriptingLabels } from '../scripting.labels';
import { ScriptContext } from '../scripting.models';
import { ScriptingService } from '../scripting.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-inspector-unit',
  host: { 'data-testid': 'scripting-editor-inspector-unit', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './inspector-unit.component.html',
})
export class ScriptingEditorInspectorUnit {
  private readonly scripting = inject(ScriptingService);
  private readonly confirms = inject(ScriptingConfirmService);
  protected readonly labels = inject(ScriptingLabels);

  readonly ctx = input.required<ScriptContext>();
  readonly unitName = computed(this.buildUnitName.bind(this));
  readonly unitLower = computed(this.buildUnitLower.bind(this));
  readonly removable = computed(this.buildRemovable.bind(this));

  remove(): void {
    void this.confirms.deleteUnit(this.ctx());
  }

  setTitle(event: Event): void {
    const field = event.target as HTMLInputElement;
    field.value = field.value.trim();
    this.scripting.setUnitTitle(this.ctx().projectId, field.value);
  }

  private buildRemovable(): boolean {
    const ctx = this.ctx();
    return !ctx.choose && ctx.config.freeUnits && ctx.script.units.length > 1;
  }

  private buildUnitName(): string {
    const ctx = this.ctx();
    return this.labels.unitNumber(ctx.config, ctx.unit?.no ?? 0);
  }

  private buildUnitLower(): string {
    return this.labels.unitLower(this.ctx().config);
  }
}
