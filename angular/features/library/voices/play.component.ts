import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon, IconSize } from '@components/icon';
import { LibraryVoice } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { PlayButtonSize } from '../library.models';
import { playIconSize } from '../library.rules';
import { LibraryVoiceService } from '../library.voices.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-voices-play',
  imports: [Icon, CoreModule],
  templateUrl: './play.component.html',
  host: { 'data-testid': 'library-voices-play' },
})
export class LibraryVoicesPlay {
  readonly voice = input.required<LibraryVoice>();
  readonly size = input<PlayButtonSize>(null);
  readonly disabled = input(false);
  readonly hint = input<string | null>(null);
  readonly labelled = input(false);
  private readonly voices = inject(LibraryVoiceService);
  iconSize(): IconSize {
    return playIconSize(this.size());
  }
  isPlaying(): boolean {
    return this.voices.playingId() === this.voice().id;
  }
  isPreparing(): boolean {
    return this.voices.preparingId() === this.voice().id;
  }
  iconName(): string {
    if (this.isPreparing()) return 'refresh';
    return this.isPlaying() ? 'pause' : 'play';
  }
  label(): LanguageKey {
    if (this.isPreparing()) return 'library.voice.preparing';
    return this.isPlaying() ? 'library.voice.stop' : 'library.voice.play';
  }
  caption(): LanguageKey {
    if (this.isPreparing()) return 'library.voice.previewPreparing';
    return this.isPlaying() ? 'library.voice.previewStop' : 'library.voice.preview';
  }
  isolate(event: Event): void {
    event.stopPropagation();
  }
  toggle(event: Event): void {
    event.stopPropagation();
    this.voices.select(this.voice().id);
    void this.voices.togglePreview(this.voice().id);
  }
}
