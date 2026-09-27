import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { speakerClass } from '@services/models/scripting.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue, setFieldValue } from '@shared/utils/dom';

import { CastRow, castRowsOf } from '../scripting.editor.rules';
import { ScriptingLabels } from '../scripting.labels';
import { ScriptContext } from '../scripting.models';
import { ScriptingService } from '../scripting.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-inspector-cast',
  host: { 'data-testid': 'scripting-editor-inspector-cast', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './inspector-cast.component.html',
})
export class ScriptingEditorInspectorCast {
  private readonly scripting = inject(ScriptingService);
  private readonly toasts = inject(ToastService);
  private readonly language = inject(LanguageService);
  readonly labels = inject(ScriptingLabels);
  readonly classOf = speakerClass;

  readonly ctx = input.required<ScriptContext>();
  readonly rows = computed(this.buildRows.bind(this));

  rename(row: CastRow, event: Event): void {
    const name = fieldValue(event).trim();
    if (!name) {
      setFieldValue(event, row.member.name);
      return;
    }
    this.scripting.renameCastMember(this.ctx().projectId, row.member.id, name);
  }

  remove(row: CastRow): void {
    this.scripting.removeCastMember(this.ctx().projectId, row.member.id);
  }

  add(field: HTMLInputElement): void {
    const name = field.value.trim();
    if (!name) {
      field.focus();
      return;
    }
    const result = this.scripting.addCastMember(this.ctx().projectId, name);
    if (result === 'duplicate') {
      this.toasts.show(this.language.translate('common.characterDuplicate'), 'warning');
      return;
    }
    field.value = '';
    field.focus();
  }

  private buildRows(): CastRow[] {
    const ctx = this.ctx();
    return castRowsOf(ctx.cast, ctx.script);
  }
}
