import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { Icon, IconSize } from './icon';

export type CoverSize = '' | 'xs' | 'md' | 'lg';

const PLACEHOLDER_ICON_SIZES: Record<CoverSize, IconSize | null> = {
  xs: null,
  '': 12,
  md: 16,
  lg: 32,
};

export function coverBackground(image: string): string {
  return image ? `url("${image}") center / cover no-repeat` : '';
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-cover',
  host: { class: 'contents' },
  imports: [Icon],
  templateUrl: './cover.html',
})
export class Cover {
  readonly image = input('');
  readonly size = input<CoverSize>('');

  get background(): string {
    return coverBackground(this.image());
  }

  get placeholderSize(): IconSize | null {
    return PLACEHOLDER_ICON_SIZES[this.size()];
  }
}
