import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { WorkflowOrder } from '@services/models/workflow.models';
import { CoreModule } from '@shared/core.module';

import { orderDiagram } from '../workflow.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workflow-order-diagram',
  host: { 'data-testid': 'workflow-order-diagram', class: 'block' },
  imports: [CoreModule],
  templateUrl: './order-diagram.component.html',
})
export class WorkflowOrderDiagram {
  readonly order = input.required<WorkflowOrder>();
  readonly rows = computed(this.buildRows.bind(this));
  readonly last = computed(this.buildLast.bind(this));

  shadeOf(slot: number): string {
    const percent = Math.round(70 - ((slot - 1) / Math.max(1, this.last() - 1)) * 55);
    return `color-mix(in srgb, var(--primary) ${percent}%, transparent)`;
  }

  private buildRows(): number[][] {
    return orderDiagram(this.order());
  }

  private buildLast(): number {
    return Math.max(...this.rows().flat());
  }
}
