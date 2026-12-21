import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { LazyList } from '@components/lazy-list';
import { UnitRail } from '@components/unit-rail';
import { UnitRow } from '@components/unit-row';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { ScriptingLabels } from '../scripting.labels';
import { RailRow, ScriptContext } from '../scripting.models';
import { ScriptingService } from '../scripting.service';

function isActiveRow(row: RailRow): boolean {
  return row.active;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-rail',
  host: { 'data-testid': 'scripting-editor-rail', class: 'contents' },
  imports: [Icon, UnitRail, UnitRow, CoreModule],
  templateUrl: './rail.component.html',
})
export class ScriptingEditorRail {
  protected readonly labels = inject(ScriptingLabels);
  private readonly scripting = inject(ScriptingService);
  private readonly toasts = inject(ToastService);
  private readonly languageService = inject(LanguageService);

  readonly ctx = input.required<ScriptContext>();
  readonly rows = new LazyList(this.buildRows.bind(this), {
    key: this.buildKey.bind(this),
    pinned: isActiveRow,
  });
  readonly unit = computed(this.buildUnit.bind(this));
  readonly unitLower = computed(this.buildUnitLower.bind(this));

  select(row: RailRow): void {
    this.scripting.selectUnit(this.ctx().projectId, row.unit.id);
  }

  addUnit(): void {
    const unit = this.scripting.addUnit(this.ctx().projectId);
    if (unit) {
      this.toasts.show(
        this.languageService.translate('scripting.editor.unitAdded', {
          unit: this.unitLower(),
          no: unit.no,
        }),
        'info',
      );
    }
  }

  private buildKey(): number {
    return this.ctx().projectId;
  }

  private buildRows(): RailRow[] {
    return this.ctx().rail;
  }

  private buildUnit(): string {
    return this.labels.unit(this.ctx().config);
  }

  private buildUnitLower(): string {
    return this.labels.unitLower(this.ctx().config);
  }
}
