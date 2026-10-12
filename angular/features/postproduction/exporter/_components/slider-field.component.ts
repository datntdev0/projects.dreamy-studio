import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Slider } from '@components/slider';

import { ExporterNumberField } from './number-field.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-slider-field',
  host: { 'data-testid': 'exporter-slider-field', class: 'contents' },
  imports: [Slider, ExporterNumberField],
  templateUrl: './slider-field.component.html',
})
export class ExporterSliderField {
  readonly digits = input(0);
  readonly label = input.required<string>();
  readonly max = input.required<number>();
  readonly min = input.required<number>();
  readonly name = input.required<string>();
  readonly origin = input<number | null>(null);
  readonly step = input(1);
  readonly unit = input('');
  readonly value = input.required<number>();
  readonly valueChange = output<number>();
}
