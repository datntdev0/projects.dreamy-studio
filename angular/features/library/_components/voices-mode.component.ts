import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SegmentOption, Segments } from '@components/segments';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { isVoicesMode, voicesModeOptions } from '../library.voices.rules';
import { LibraryVoiceService } from '../library.voices.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-voices-mode',
  imports: [Segments, CoreModule],
  templateUrl: './voices-mode.component.html',
  host: { 'data-testid': 'library-voices-mode' },
})
export class LibraryVoicesMode {
  readonly voices = inject(LibraryVoiceService);
  private readonly languageService = inject(LanguageService);
  private readonly translate = this.languageService.translate.bind(this.languageService);

  get options(): SegmentOption[] {
    return voicesModeOptions(this.translate);
  }

  onChange(value: string): void {
    if (isVoicesMode(value)) this.voices.mode.set(value);
  }
}
