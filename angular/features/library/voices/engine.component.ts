import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { LibraryVoice } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';

import { engineIcon } from '../library.voices.rules';
import { LibraryVoiceService } from '../library.voices.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-voices-engine',
  imports: [Icon, CoreModule],
  templateUrl: './engine.component.html',
  host: { 'data-testid': 'library-voices-engine' },
})
export class LibraryVoicesEngine {
  readonly voice = input.required<LibraryVoice>();
  private readonly voices = inject(LibraryVoiceService);
  icon(): 'cpu' | 'cloud' {
    return engineIcon(this.voice().engineKind);
  }
  name(): string {
    return this.voices.engineName(this.voice());
  }
  ready(): boolean {
    return this.voices.isReady(this.voice());
  }
}
