import { ChangeDetectionStrategy, Component } from '@angular/core';

import { CANVAS_SOCKET_TYPES } from '../canvas.defs';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-inspector-legend',
  host: { 'data-testid': 'cv-inspector-legend', style: 'display: contents' },
  template: `
    <div class="cv-legend">
      @for (type of types; track type) {
        <span [class]="'t-' + type" data-testid="cv-inspector-legend-type">
          <i></i>
          {{ type }}
        </span>
      }
    </div>
  `,
})
export class CanvasInspectorLegend {
  readonly types = CANVAS_SOCKET_TYPES;
}
