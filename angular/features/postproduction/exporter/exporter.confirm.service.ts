import { inject, Injectable } from '@angular/core';
import { ExporterTrack } from '@services/models/exporter.models';
import { DialogService } from '@shared/dialogs/dialog.service';
import { LanguageService } from '@shared/language/language.service';

@Injectable({ providedIn: 'root' })
export class ExporterConfirmService {
  private readonly dialogs = inject(DialogService);
  private readonly language = inject(LanguageService);

  deleteTrack(track: ExporterTrack, clipCount: number): Promise<boolean> {
    return this.dialogs.ask({
      title: this.language.translate('exporter.track.delete.title'),
      eyebrow: this.language.translate('exporter.export.eyebrow'),
      closeLabel: this.language.translate('common.close'),
      message: this.language.translate('exporter.track.delete.question', { name: track.name }),
      warning: this.language.translate('exporter.track.delete.warning', { count: clipCount }),
      confirmLabel: this.language.translate('common.delete'),
      confirmIcon: 'trash',
      tone: 'danger',
    });
  }
}
