import { ChangeDetectionStrategy, Component, computed, HostListener, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { LibrarySound } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { durationText, formatBytes, formatIsoMinute } from '@shared/utils/format';

import { LibrarySoundEq } from '../_components/sound-eq.component';
import { LibrarySoundPlay } from '../_components/sound-play.component';
import { LibrarySoundTime } from '../_components/sound-time.component';
import { LibrarySoundWave } from '../_components/sound-wave.component';
import { LibraryDialogsService } from '../library.dialogs.service';
import { LibraryService } from '../library.service';
import { LibrarySoundPlayer } from '../library.sounds.player';
import { audioText, soundCode } from '../library.sounds.rules';
import { LibrarySoundService } from '../library.sounds.service';

function sameId(id: number, sound: LibrarySound): boolean {
  return sound.id === id;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-sound-preview-dialog',
  imports: [Icon, CoreModule, LibrarySoundEq, LibrarySoundPlay, LibrarySoundTime, LibrarySoundWave],
  templateUrl: './sound-preview.dialog.html',
  host: { 'data-testid': 'library-sound-preview-dialog' },
})
export class LibrarySoundPreviewDialog {
  private readonly dialogs = inject(LibraryDialogsService);
  private readonly sounds = inject(LibrarySoundService);
  private readonly library = inject(LibraryService);
  private readonly player = inject(LibrarySoundPlayer);
  readonly sound = computed(this.findSound.bind(this));
  readonly position = computed(this.buildPosition.bind(this));
  close(): void {
    this.player.stop();
    this.dialogs.closePreview();
  }
  previous(): void {
    this.move(-1);
  }
  next(): void {
    this.move(1);
  }
  hasPrevious(): boolean {
    return this.position().index > 0;
  }
  hasNext(): boolean {
    const position = this.position();
    return position.index >= 0 && position.index + 1 < position.total;
  }
  code(sound: LibrarySound): string {
    return soundCode(sound.id);
  }
  duration(sound: LibrarySound): string {
    return durationText(sound.durationMs);
  }
  audio(sound: LibrarySound): string {
    return audioText(sound);
  }
  size(sound: LibrarySound): string {
    return formatBytes(sound.size);
  }
  added(sound: LibrarySound): string {
    return formatIsoMinute(sound.createdAt);
  }
  collection(sound: LibrarySound): string {
    return sound.collectionId === null
      ? ''
      : (this.library.collectionById(sound.collectionId)?.name ?? '—');
  }
  rightsKey(sound: LibrarySound): LanguageKey {
    return `library.rights.${sound.rights}` as LanguageKey;
  }
  @HostListener('document:keydown', ['$event']) onKeydown(event: KeyboardEvent): void {
    if (!this.sound()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.previous();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.next();
    }
  }
  private findSound(): LibrarySound | null {
    const id = this.dialogs.previewSoundId();
    return id === null ? null : (this.sounds.items().find(sameId.bind(null, id)) ?? null);
  }
  private sequence() {
    return (
      this.dialogs.previewSequence() ??
      this.sounds.visible().map((sound) => ({ kind: 'sound' as const, id: sound.id }))
    );
  }
  private buildPosition(): { index: number; total: number } {
    const sound = this.sound();
    const sequence = this.sequence();
    return {
      index: sound ? sequence.findIndex((ref) => ref.kind === 'sound' && ref.id === sound.id) : -1,
      total: sequence.length,
    };
  }
  private move(offset: number): void {
    const ref = this.sequence()[this.position().index + offset];
    if (!ref) return;
    this.dialogs.openPreviewRef(ref, this.sequence());
    const target =
      ref.kind === 'sound' ? this.sounds.items().find(sameId.bind(null, ref.id)) : undefined;
    if (target) void this.player.toggle(target);
    else this.player.stop();
  }
}
