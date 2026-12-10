import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { AudiobookContext } from '../audiobook.models';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-production-banners',
  host: { 'data-testid': 'audiobook-production-banners', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './banners.component.html',
})
export class AudiobookProductionBanners {
  readonly ctx = input.required<AudiobookContext>();
}
