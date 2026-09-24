import { ChangeDetectionStrategy, Component, input } from '@angular/core';
export type BadgeTone =
  'default' | 'primary' | 'running' | 'success' | 'warning' | 'danger' | 'info';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-badge',
  templateUrl: './badge.html',
})
export class Badge {
  readonly tone = input<BadgeTone>('default');
}
