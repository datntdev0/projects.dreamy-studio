import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal, untracked } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { LibraryContextService } from '@services/library-context.service';
import { LibraryImage } from '@services/models/library.models';
import { CoreModule } from '@shared/core.module';

import { LookbookDialogsService, LookbookLibraryState } from '../lookbook.dialogs.service';
import { LookbookGenerationService } from '../lookbook.generation.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lookbook-library-dialog',
  host: { 'data-testid': 'lookbook-library-dialog', class: 'contents' },
  imports: [Button, Icon, CoreModule],
  templateUrl: './library.dialog.html',
})
export class LookbookLibraryDialog {
  private readonly generation = inject(LookbookGenerationService);
  private readonly dialogs = inject(LookbookDialogsService);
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
    if (state && imageId !== null) {
      void this.generation.importLibrary(state.projectId, state.entryId, state.variantId, imageId);
    }
    this.close();
  }

  private buildState(): LookbookLibraryState | null {
    return this.dialogs.library();
  }

  private buildItems(): LibraryImage[] {
    return this.library.images.items();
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
