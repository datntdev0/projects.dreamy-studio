import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { AssetPatch, AssetRights, LibraryVideo } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { durationText, formatBytes, formatIsoMinute } from '@shared/utils/format';

import { LibraryConfirmService } from '../library.confirm.service';
import { LibraryDialogsService } from '../library.dialogs.service';
import { clearTagField, collectionIdOf, collectionPickerOptions } from '../library.rules';
import { collectionPickerValue, enteredTag, libraryErrorKey } from '../library.rules';
import { NEW_COLLECTION, rightsPickerOptions } from '../library.rules';
import { LibraryService } from '../library.service';
import { frameText, videoCode } from '../library.videos.rules';
import { LibraryVideoService } from '../library.videos.service';

const MAX_TAGS = 12;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-videos-inspector-panel',
  imports: [Icon, Picker, CoreModule],
  templateUrl: './inspector.panel.html',
  host: { 'data-testid': 'library-videos-inspector-panel' },
})
export class LibraryVideosInspectorPanel {
  readonly videoId = input<number | undefined>();
  readonly videos = inject(LibraryVideoService);
  readonly library = inject(LibraryService);
  private readonly dialogs = inject(LibraryDialogsService);
  private readonly confirms = inject(LibraryConfirmService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  readonly collectionOptions = computed(this.buildCollectionOptions.bind(this));
  readonly rightsOptions = computed(this.buildRightsOptions.bind(this));
  readonly video = computed(this.resolveVideo.bind(this));

  collectionValue(video: LibraryVideo): string {
    return collectionPickerValue(video.collectionId);
  }

  code(video: LibraryVideo): string {
    return videoCode(video.id);
  }

  duration(video: LibraryVideo): string {
    return durationText(video.durationMs);
  }

  frame(video: LibraryVideo): string {
    return frameText(video);
  }

  size(video: LibraryVideo): string {
    return formatBytes(video.size);
  }

  addedAt(video: LibraryVideo): string {
    return formatIsoMinute(video.createdAt);
  }

  originKey(video: LibraryVideo): LanguageKey {
    return video.origin === 'app' ? 'library.origin.app' : 'library.origin.upload';
  }

  nameKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      (event.target as HTMLInputElement).blur();
    }
  }

  nameBlur(video: LibraryVideo, event: Event): void {
    const field = event.target as HTMLInputElement;
    const name = field.value.trim();
    if (!name || name === video.name) {
      field.value = video.name;
      return;
    }
    void this.rename(video, name);
  }

  removeTag(video: LibraryVideo, tag: string): void {
    void this.save(video, { tags: video.tags.filter((value) => value !== tag) });
  }

  addTag(video: LibraryVideo, event: KeyboardEvent): void {
    const tag = enteredTag(event);
    if (!tag) {
      return;
    }
    if (video.tags.includes(tag)) {
      this.toasts.show(
        this.languageService.translate('library.video.toast.tagExists', { tag }),
        'warning',
      );
      return;
    }
    if (video.tags.length >= MAX_TAGS) {
      this.toasts.show(this.languageService.translate('library.video.toast.tagLimit'), 'warning');
      return;
    }
    clearTagField(event);
    void this.save(video, { tags: [...video.tags, tag] });
  }

  setCollection(video: LibraryVideo, value: string): void {
    if (value === NEW_COLLECTION) {
      this.dialogs.openCreateCollection();
      return;
    }
    const collectionId = collectionIdOf(value);
    if (collectionId !== video.collectionId) {
      void this.save(video, { collectionId });
    }
  }

  setRights(video: LibraryVideo, value: string): void {
    const rights = value as AssetRights;
    if (rights !== video.rights) {
      void this.save(video, { rights });
    }
  }

  remove(video: LibraryVideo): void {
    this.confirms.deleteVideos([video.id]);
  }

  private async rename(video: LibraryVideo, name: string): Promise<void> {
    try {
      const updated = await this.videos.update(video.id, { name });
      if (updated.name !== name) {
        this.toasts.show(
          this.languageService.translate('library.video.toast.renamed', { name: updated.name }),
          'warning',
        );
      } else {
        this.toasts.show(this.languageService.translate('library.video.toast.updated'));
      }
    } catch (cause) {
      this.notifyFailure(cause);
    }
  }

  private async save(video: LibraryVideo, patch: AssetPatch): Promise<void> {
    try {
      await this.videos.update(video.id, patch);
      this.toasts.show(this.languageService.translate('library.video.toast.updated'));
    } catch (cause) {
      this.notifyFailure(cause);
    }
  }

  private notifyFailure(cause: unknown): void {
    this.toasts.show(
      this.languageService.translate(libraryErrorKey(cause) as LanguageKey),
      'danger',
    );
  }

  private buildCollectionOptions(): PickerOption[] {
    return collectionPickerOptions(
      this.library.collections(),
      this.languageService.translate('library.image.field.collectionNoneInspector'),
      this.languageService.translate('library.image.field.collectionNew'),
    );
  }

  private buildRightsOptions(): PickerOption[] {
    return rightsPickerOptions(this.languageService.translate.bind(this.languageService));
  }

  private resolveVideo(): LibraryVideo | null {
    const id = this.videoId();
    return id === undefined
      ? this.videos.selected()
      : (this.videos.items().find(this.hasId.bind(null, id)) ?? null);
  }

  private hasId(id: number, video: LibraryVideo): boolean {
    return video.id === id;
  }
}
