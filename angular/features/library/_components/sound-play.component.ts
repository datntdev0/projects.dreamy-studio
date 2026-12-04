import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon, IconSize } from '@components/icon';
import { LibrarySound } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { PlayButtonSize } from '../library.models';
import { playIconSize } from '../library.rules';
import { LibrarySoundPlayer } from '../library.sounds.player';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-sound-play',
  imports: [Icon, CoreModule],
  templateUrl: './sound-play.component.html',
  host: { 'data-testid': 'library-sound-play', class: 'contents' },
})
export class LibrarySoundPlay {
  readonly sound = input.required<LibrarySound>();
  readonly size = input<PlayButtonSize>(null);
  readonly player = inject(LibrarySoundPlayer);
  iconSize(): IconSize {
    return playIconSize(this.size());
  }
  isCurrent(): boolean {
    return this.player.currentId() === this.sound().id;
  }
  isPlaying(): boolean {
    return this.isCurrent() && this.player.playing();
  }
  label(): LanguageKey {
    return this.isPlaying() ? 'common.pause' : 'common.play';
  }
  toggle(event: Event): void {
    event.stopPropagation();
    void this.player.toggle(this.sound());
  }
}
