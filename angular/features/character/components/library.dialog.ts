import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryImage } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';

import { CharacterDialogsService } from '../character.dialogs.service';
import { CharacterService } from '../character.service';

const CHARACTER_TAG = 'character';

function characterFirst(a: LibraryImage, b: LibraryImage): number {
  return Number(b.tags.includes(CHARACTER_TAG)) - Number(a.tags.includes(CHARACTER_TAG));
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-character-library-dialog',
  host: { 'data-testid': 'character-library-dialog', class: 'contents' },
  imports: [Button, Icon, CoreModule],
  templateUrl: './library.dialog.html',
})
export class CharacterLibraryDialog {
  private readonly characters = inject(CharacterService);
  private readonly dialogs = inject(CharacterDialogsService);

  private readonly library = inject(LibraryContextService);
  readonly state = computed(this.buildState.bind(this));
  readonly items = computed(this.buildItems.bind(this));
  readonly picked = signal<number | null>(null);

  constructor() {
    effect(this.syncOpen.bind(this));
  }

  close(): void {
    this.dialogs.close();
  }

  thumb(id: number): string | null {
    return this.library.imageThumbs.get(id);
  }

  pick(image: LibraryImage): void {
    this.picked.set(image.id);
  }

  confirm(): void {
    const state = this.state();
    const imageId = this.picked();
    const ref = state?.refs[0];
    if (state && ref && imageId !== null) {
      void this.characters.importSheet(state.projectId, ref, { kind: 'library', imageId });
    }
    this.close();
  }

  private buildState(): ReturnType<CharacterDialogsService['stateOf']> {
    return this.dialogs.stateOf('library');
  }

  private buildItems(): LibraryImage[] {
    return [...this.library.images.items()].sort(characterFirst);
  }

  private syncOpen(): void {
    if (this.state()) {
      untracked(this.prepare.bind(this));
    }
  }

  private prepare(): void {
    this.picked.set(null);
    void this.library.images.ensureLoaded();
  }
}
