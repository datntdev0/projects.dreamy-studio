import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { AudiobookLabels } from '../audiobook.labels';
import { AudiobookPlayerService } from '../audiobook.player.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-production-player',
  host: { 'data-testid': 'audiobook-production-player', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './player.component.html',
})
export class AudiobookProductionPlayer {
  protected readonly player = inject(AudiobookPlayerService);
  private readonly labels = inject(AudiobookLabels);

  readonly title = computed(this.buildTitle.bind(this));
  readonly time = computed(this.buildTime.bind(this));

  private buildTitle(): string {
    const item = this.player.current();
    return item ? this.player.titleOf(item) : '';
  }

  private buildTime(): string {
    return `${this.labels.duration(this.player.elapsed())} / ${this.labels.duration(this.player.total())}`;
  }
}
