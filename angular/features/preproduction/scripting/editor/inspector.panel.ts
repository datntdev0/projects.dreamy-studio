import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { ScriptContext } from '../scripting.models';
import { ScriptingService } from '../scripting.service';
import { ScriptingEditorInspectorCast } from './inspector-cast.component';
import { ScriptingEditorInspectorScenes } from './inspector-scenes.component';
import { ScriptingEditorInspectorUnit } from './inspector-unit.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-inspector-panel',
  host: { 'data-testid': 'scripting-editor-inspector-panel', class: 'contents' },
  imports: [
    ScriptingEditorInspectorUnit,
    ScriptingEditorInspectorScenes,
    ScriptingEditorInspectorCast,
  ],
  templateUrl: './inspector.panel.html',
})
export class ScriptingEditorInspectorPanel {
  private readonly scripting = inject(ScriptingService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));

  private buildContext(): ScriptContext | null {
    return this.scripting.contextOf(this.projectId());
  }
}
