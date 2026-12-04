import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { ScriptContext } from '../scripting.models';
import { ScriptingEditorEmpty } from './empty.component';
import { ScriptingEditorPage } from './page.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-scripting-editor-body',
  host: { 'data-testid': 'scripting-editor-body', class: 'contents' },
  imports: [ScriptingEditorEmpty, ScriptingEditorPage],
  templateUrl: './body.component.html',
})
export class ScriptingEditorBody {
  readonly ctx = input.required<ScriptContext>();
}
