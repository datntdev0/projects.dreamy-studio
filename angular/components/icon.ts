import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type IconSize = 12 | 14 | 16 | 20 | 24 | 28 | 32 | 40 | 48;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-icon',
  templateUrl: './icon.html',
})
export class Icon {
  readonly name = input('plus');
  readonly size = input<IconSize>(16);
  readonly label = input('');
}
