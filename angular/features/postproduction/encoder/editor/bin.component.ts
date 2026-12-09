import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { EncoderMedia, EncoderTimeline } from '@services/models/encoder.models';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import { EncoderBinFilter, EncoderBinGroup, EncoderView } from '../encoder.models';
import { BIN_FILTERS, binGroups, isTimed, kindKey, MEDIA_ICONS } from '../encoder.rules';
import { MEDIA_MIME } from '../encoder.rules';
import { secondsText, SOURCE_ICONS, usageCount } from '../encoder.rules';
import { EncoderService } from '../encoder.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-encoder-editor-bin',
  host: { 'data-testid': 'encoder-editor-bin', class: 'enc-bin' },
  imports: [Icon, Resizer, CoreModule],
  templateUrl: './bin.component.html',
})
export class EncoderEditorBin {
  private readonly encoder = inject(EncoderService);

  readonly projectId = input.required<number>();
  readonly width = this.encoder.binWidth;
  readonly limits = this.encoder.binLimits;
  readonly view = computed(this.buildView.bind(this));
  readonly timeline = computed(this.buildTimeline.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly total = computed(this.buildTotal.bind(this));
  readonly refreshing = signal(false);
  readonly importing = signal(false);
  readonly filters = BIN_FILTERS;
  readonly kindKey = kindKey;
  readonly mediaIcons = MEDIA_ICONS;
  readonly sourceIcons = SOURCE_ICONS;

  setFilter(filter: EncoderBinFilter): void {
    this.encoder.patchView(this.projectId(), { binFilter: filter });
  }

  setQuery(event: Event): void {
    this.encoder.patchView(this.projectId(), { binQuery: fieldValue(event) });
  }

  append(media: EncoderMedia): void {
    this.encoder.append(this.projectId(), media.id);
  }

  async refresh(): Promise<void> {
    this.refreshing.set(true);
    try {
      await this.encoder.refreshMedia(this.projectId());
    } finally {
      this.refreshing.set(false);
    }
  }

  async importImage(): Promise<void> {
    this.importing.set(true);
    try {
      await this.encoder.importImages(this.projectId());
    } finally {
      this.importing.set(false);
    }
  }

  dragStart(media: EncoderMedia, event: DragEvent): void {
    event.dataTransfer?.setData(MEDIA_MIME, media.id);
    event.dataTransfer?.setData('text/plain', media.name);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copy';
    }
  }

  durationOf(media: EncoderMedia): string {
    return isTimed(media.kind) ? secondsText(media.durationMs) : '';
  }

  usesOf(media: EncoderMedia): number {
    const timeline = this.timeline();
    return timeline ? usageCount(timeline, media.id) : 0;
  }

  thumbOf(media: EncoderMedia): string | null {
    const source = media.thumb ?? (media.kind === 'image' ? media.url : null);
    return source ? `url("${source}")` : null;
  }

  private buildView(): EncoderView {
    return this.encoder.viewOf(this.projectId());
  }

  private buildTimeline(): EncoderTimeline | null {
    return this.encoder.timelineOf(this.projectId());
  }

  private buildGroups(): EncoderBinGroup[] {
    const timeline = this.timeline();
    return timeline ? binGroups(timeline, this.view()) : [];
  }

  private buildTotal(): number {
    return this.timeline()?.media.length ?? 0;
  }
}
