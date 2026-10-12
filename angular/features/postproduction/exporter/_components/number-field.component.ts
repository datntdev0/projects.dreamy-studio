import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { fieldValue, setFieldValue } from '@shared/utils/dom';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-number-field',
  host: { 'data-testid': 'exporter-number-field', class: 'contents' },
  templateUrl: './number-field.component.html',
})
export class ExporterNumberField {
  readonly digits = input(0);
  readonly disabled = input(false);
  readonly label = input.required<string>();
  readonly max = input(Number.MAX_SAFE_INTEGER);
  readonly min = input(0);
  readonly name = input.required<string>();
  readonly step = input(1);
  readonly unit = input('');
  readonly value = input.required<number>();
  readonly valueChange = output<number>();

  commit(event: Event): void {
    const typed = fieldValue(event).trim();
    const parsed = typed === '' ? this.value() : Number(typed);
    const next = Math.min(this.max(), Math.max(this.min(), parsed));
    setFieldValue(event, this.format(next));
    if (next !== this.value()) {
      this.valueChange.emit(next);
    }
  }

  format(value: number): string {
    return value.toFixed(this.digits());
  }
}
