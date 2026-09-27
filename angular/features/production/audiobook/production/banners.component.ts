import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { AudiobookLabels } from '../audiobook.labels';
import { AudiobookContext, Blocker } from '../audiobook.models';
import { AudiobookNavigation } from '../audiobook.navigation';
import { AudiobookService } from '../audiobook.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-production-banners',
  host: { 'data-testid': 'audiobook-production-banners', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './banners.component.html',
})
export class AudiobookProductionBanners {
  protected readonly labels = inject(AudiobookLabels);
  private readonly audiobook = inject(AudiobookService);
  private readonly navigation = inject(AudiobookNavigation);

  readonly ctx = input.required<AudiobookContext>();

  editBlock(blocker: Blocker): void {
    if (blocker.blockId) {
      this.navigation.editBlock(this.ctx().projectId, blocker.blockId);
    }
  }

  openVoices(): void {
    this.audiobook.setMode(this.ctx().projectId, 'voices');
  }
}
