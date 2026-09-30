import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { CanvasService } from '../canvas.service';
import { OutputItem, outputItems, thumbStyle } from './outputs.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-outputs',
  host: { 'data-testid': 'cv-outputs' },
  imports: [Icon, CoreModule],
  templateUrl: './outputs.component.html',
})
export class CanvasOutputs {
  private readonly canvas = inject(CanvasService);

  readonly projectId = input.required<number>();
  readonly items = computed(this.buildItems.bind(this));
  readonly thumbStyle = thumbStyle;

  open(item: OutputItem): void {
    const projectId = this.projectId();
    this.canvas.selectVersion(projectId, item.nodeId, item.no);
    this.canvas.requestFocus(projectId, item.nodeId);
  }

  preview(item: OutputItem): void {
    this.canvas.openPreview(this.projectId(), item.nodeId, item.no);
  }

  private buildItems(): OutputItem[] {
    const state = this.canvas.stateOf(this.projectId());
    return state ? outputItems(state.graph) : [];
  }
}
