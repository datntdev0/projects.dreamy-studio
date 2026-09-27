import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { LibraryVideo } from '@services/models/library.models';
import { durationText } from '@shared/utils/format';

import { LibraryVideoService } from '../library.videos.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-video-media',
  imports: [Icon],
  templateUrl: './video-media.component.html',
  host: { 'data-testid': 'library-video-media', class: 'contents' },
})
export class LibraryVideoMedia {
  readonly video = input.required<LibraryVideo>();
  private readonly videos = inject(LibraryVideoService);
  readonly poster = computed(this.resolvePoster.bind(this));

  duration(): string {
    return durationText(this.video().durationMs);
  }

  private resolvePoster(): string {
    return this.videos.poster(this.video().id) ?? '';
  }
}
