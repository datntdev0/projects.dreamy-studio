import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ScriptingDiffSegment } from '@services/models/assistant.models';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-cards-segments',
  templateUrl: './segments.component.html',
  host: {
    'data-testid': 'assistant-cards-segments',
    class: 'asst-diff-text block text-body-sm lh-relaxed text-break text-body',
  },
})
export class AssistantCardsSegments {
  readonly segments = input.required<ScriptingDiffSegment[]>();
}
