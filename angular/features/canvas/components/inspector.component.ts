import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { CanvasState } from '../canvas.models';
import { CanvasService } from '../canvas.service';
import { CanvasInspectorNode } from './inspector-node.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-inspector',
  host: { 'data-testid': 'cv-inspector', class: 'contents' },
  imports: [CanvasInspectorNode],
  templateUrl: './inspector.component.html',
})
export class CanvasInspector {
  private readonly canvas = inject(CanvasService);

  readonly projectId = input.required<number>();
  readonly state = computed(this.buildState.bind(this));

  private buildState(): CanvasState | null {
    return this.canvas.stateOf(this.projectId());
  }
}
