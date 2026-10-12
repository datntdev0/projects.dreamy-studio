import { ChangeDetectionStrategy, Component, Input, input, output } from '@angular/core';
import { fieldValue } from '@shared/utils/dom';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-slider',
  templateUrl: './slider.html',
})
export class Slider {
  readonly label = input('Value');
  readonly min = input(0);
  readonly max = input(100);
  readonly origin = input<number | null>(null);
  readonly step = input(1);
  @Input() value = 0;
  readonly valueChange = output<number>();

  fillEnd(): number {
    return Math.max(this.ratio(this.value), this.ratio(this.origin() ?? this.min()));
  }

  fillStart(): number {
    return Math.min(this.ratio(this.value), this.ratio(this.origin() ?? this.min()));
  }

  onInput(event: Event): void {
    this.value = Number(fieldValue(event));
    this.valueChange.emit(this.value);
  }

  private ratio(value: number): number {
    const span = this.max() - this.min();
    return span > 0 ? Math.min(1, Math.max(0, (value - this.min()) / span)) : 0;
  }
}
