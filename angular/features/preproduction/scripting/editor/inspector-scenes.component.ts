import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { CoreModule } from '@shared/core.module';

import { SceneRow, sceneRowsOf } from '../scripting.editor.rules';
import { ScriptingLabels } from '../scripting.labels';
import { ScriptContext } from '../scripting.models';
import { ScriptingService } from '../scripting.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-inspector-scenes',
  host: { 'data-testid': 'scripting-editor-inspector-scenes', class: 'contents' },
  imports: [CoreModule],
  templateUrl: './inspector-scenes.component.html',
})
export class ScriptingEditorInspectorScenes {
  private readonly scripting = inject(ScriptingService);
  readonly labels = inject(ScriptingLabels);

  readonly ctx = input.required<ScriptContext>();
  readonly rows = computed(this.buildRows.bind(this));

  select(row: SceneRow): void {
    const projectId = this.ctx().projectId;
    this.scripting.selectUnit(projectId, row.unit.id);
    this.scripting.gotoBlock(projectId, row.block.id);
  }

  private buildRows(): SceneRow[] {
    return sceneRowsOf(this.ctx().script);
  }
}
