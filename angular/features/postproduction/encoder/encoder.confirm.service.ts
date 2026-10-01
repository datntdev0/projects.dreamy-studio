import { inject, Injectable } from '@angular/core';
import { EncoderTrack } from '@services/models/encoder.models';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageService } from '@shared/language/language.service';

@Injectable({ providedIn: 'root' })
export class EncoderConfirmService {
  private readonly dialogs = inject(DialogService);
  private readonly language = inject(LanguageService);

  deleteTrack(track: EncoderTrack, clipCount: number): Promise<boolean> {
    return this.dialogs.ask({
      title: this.language.translate('encoder.track.delete.title'),
      eyebrow: this.language.translate('encoder.export.eyebrow'),
      closeLabel: this.language.translate('common.close'),
      message: this.language.translate('encoder.track.delete.question', { name: track.name }),
      warning: this.language.translate('encoder.track.delete.warning', { count: clipCount }),
      confirmLabel: this.language.translate('common.delete'),
      confirmIcon: 'trash',
      tone: 'danger',
    });
  }
}
