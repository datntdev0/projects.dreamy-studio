import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { SegmentOption, Segments } from '@components/segments';
import { filterAssetRows } from '@features/library/library.assets.rules';
import { LIBRARY_KINDS } from '@features/library/library.models';
import { durationText, formatIsoMinute } from '@features/library/library.rules';
import { LibraryStoreService } from '@services/library-store.service';
import { LibraryKind } from '@services/models/library.models';
import { Dialog } from '@shared/dialogs/dialog.component';
import { LanguagePipe } from '@shared/language/language.pipe';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { LibraryPickerItem, LibraryPickerRequest } from './library-picker.models';
import { LibraryPickerService } from './library-picker.service';

const ALL_KINDS: LibraryKind[] = LIBRARY_KINDS.map(kindId);

function kindId(entry: { id: LibraryKind }): LibraryKind {
  return entry.id;
}

function isKindEntry(kind: LibraryKind, entry: { id: LibraryKind }): boolean {
  return entry.id === kind;
}

function sameItem(id: number, item: LibraryPickerItem): boolean {
  return item.id === id;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-picker',
  imports: [Button, Dialog, Icon, LanguagePipe, Segments],
  templateUrl: './library-picker.component.html',
  host: { 'data-testid': 'library-picker' },
})
export class LibraryPicker {
  private readonly picker = inject(LibraryPickerService);
  private readonly store = inject(LibraryStoreService);
  private readonly languageService = inject(LanguageService);
  private epoch = 0;

  readonly request = this.picker.current;
  readonly kind = signal<LibraryKind>('image');
  readonly query = signal('');
  readonly rows = signal<LibraryPickerItem[]>([]);
  readonly loading = signal(false);
  readonly selectedId = signal<number | null>(null);
  readonly previewSrc = signal<string | null>(null);
  readonly kindOptions = computed(this.buildKindOptions.bind(this));
  readonly visible = computed(this.buildVisible.bind(this));
  readonly selected = computed(this.buildSelected.bind(this));

  constructor() {
    effect(this.syncRequest.bind(this));
  }

  onKind(value: string): void {
    const kind = value as LibraryKind;
    if (this.isLocked() || kind === this.kind()) {
      return;
    }
    this.kind.set(kind);
    void this.load(kind);
  }

  onQuery(event: Event): void {
    this.query.set(fieldValue(event));
  }

  select(item: LibraryPickerItem): void {
    this.selectedId.set(item.id);
    void this.loadPreview(item);
  }

  choose(item: LibraryPickerItem): void {
    this.picker.pick(item);
  }

  confirm(): void {
    const item = this.selected();
    if (item) {
      this.choose(item);
    }
  }

  close(): void {
    this.picker.close();
  }

  kindIcon(kind: LibraryKind): string {
    return LIBRARY_KINDS.find(isKindEntry.bind(null, kind))?.icon ?? 'image';
  }

  meta(item: LibraryPickerItem): string {
    const created = formatIsoMinute(item.createdAt);
    if (item.sound) {
      return `${durationText(item.sound.durationMs)} · ${created}`;
    }
    if (item.video) {
      return `${durationText(item.video.durationMs)} · ${item.video.width}×${item.video.height}`;
    }
    if (item.image) {
      return `${item.image.width}×${item.image.height} · ${created}`;
    }
    if (item.voice) {
      return `${item.voice.language} · ${item.voice.engine}`;
    }
    return created;
  }

  private isLocked(): boolean {
    return this.request()?.options.locked === true;
  }

  private allowedKinds(request: LibraryPickerRequest | null): LibraryKind[] {
    const options = request?.options;
    if (options?.locked && options.kind) {
      return [options.kind];
    }
    return options?.kinds?.length ? options.kinds : ALL_KINDS;
  }

  private buildKindOptions(): SegmentOption[] {
    const allowed = this.allowedKinds(this.request());
    return LIBRARY_KINDS.filter(this.isAllowed.bind(this, allowed)).map(this.toOption.bind(this));
  }

  private isAllowed(allowed: LibraryKind[], entry: { id: LibraryKind }): boolean {
    return allowed.includes(entry.id);
  }

  private toOption(entry: (typeof LIBRARY_KINDS)[number]): SegmentOption {
    return { value: entry.id, label: this.languageService.translate(entry.labelKey) };
  }

  private buildVisible(): LibraryPickerItem[] {
    return filterAssetRows(this.rows(), { query: this.query(), collection: null, tags: [] });
  }

  private buildSelected(): LibraryPickerItem | null {
    const id = this.selectedId();
    return id === null ? null : (this.visible().find(sameItem.bind(null, id)) ?? null);
  }

  private syncRequest(): void {
    const request = this.request();
    untracked(this.prepare.bind(this, request));
  }

  private prepare(request: LibraryPickerRequest | null): void {
    this.epoch += 1;
    this.rows.set([]);
    this.query.set('');
    this.selectedId.set(null);
    this.previewSrc.set(null);
    this.loading.set(false);
    if (!request) {
      return;
    }
    const allowed = this.allowedKinds(request);
    const preferred = request.options.kind;
    this.kind.set(preferred && allowed.includes(preferred) ? preferred : allowed[0]);
    void this.load(this.kind());
  }

  private async load(kind: LibraryKind): Promise<void> {
    const epoch = ++this.epoch;
    this.rows.set([]);
    this.selectedId.set(null);
    this.previewSrc.set(null);
    this.loading.set(true);
    try {
      const rows = await this.store.list(kind);
      if (epoch === this.epoch) {
        this.rows.set(rows);
      }
    } catch {
      if (epoch === this.epoch) {
        this.rows.set([]);
      }
    } finally {
      if (epoch === this.epoch) {
        this.loading.set(false);
      }
    }
  }

  private async loadPreview(item: LibraryPickerItem): Promise<void> {
    this.previewSrc.set(null);
    const epoch = this.epoch;
    try {
      const src = await this.previewSource(item);
      if (epoch === this.epoch && this.selectedId() === item.id) {
        this.previewSrc.set(src);
      }
    } catch {
      return;
    }
  }

  private previewSource(item: LibraryPickerItem): Promise<string | null> {
    if (item.image) {
      return this.store.imageThumb(item.id);
    }
    if (item.video?.hasPoster) {
      return this.store.videoPoster(item.id);
    }
    return Promise.resolve(null);
  }
}
