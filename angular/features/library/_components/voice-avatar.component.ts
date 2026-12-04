import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { LibraryVoice } from '@services/models/library.models';
import { nameTone } from '@shared/utils/monogram';

import { voiceMonogram } from '../library.voices.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-voice-avatar',
  templateUrl: './voice-avatar.component.html',
  host: { 'data-testid': 'library-voice-avatar', class: 'contents' },
})
export class LibraryVoiceAvatar {
  readonly voice = input.required<LibraryVoice>();
  monogram(): string {
    return voiceMonogram(this.voice().name);
  }
  tone(): number {
    return nameTone(this.voice().name);
  }
}
