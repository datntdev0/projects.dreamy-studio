import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon, IconSize } from '@components/icon';
import { LibraryVideo } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';

import { LibraryDialogsService } from '../library.dialogs.service';
import { PlayButtonSize } from '../library.models';
import { playIconSize } from '../library.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-video-play',
  imports: [Icon, CoreModule],
  templateUrl: './video-play.component.html',
  host: { 'data-testid': 'library-video-play', class: 'contents' },
})
export class LibraryVideoPlay {
  readonly video = input.required<LibraryVideo>();
  readonly size = input<PlayButtonSize>(null);
  private readonly dialogs = inject(LibraryDialogsService);

  iconSize(): IconSize {
    return playIconSize(this.size());
  }
  open(event: Event): void {
    event.stopPropagation();
    this.dialogs.openVideoPreview(this.video().id);
  }
}
