import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Button } from '@components/button';
import { CoreModule } from '@shared/core.module';
import { fieldChecked, fieldValue } from '@shared/utils/dom';

import { PronunciationDraft } from '../library.pronunciations.models';
import { EMPTY_DRAFT } from '../library.pronunciations.rules';
import { LibraryPronunciationService } from '../library.pronunciations.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-pronunciation-dialog',
  imports: [Button, CoreModule],
  templateUrl: './pronunciation.dialog.html',
  host: { 'data-testid': 'library-pronunciation-dialog' },
})
export class LibraryPronunciationDialog {
  private readonly pronunciations = inject(LibraryPronunciationService);
  readonly open = this.pronunciations.createOpen;
  readonly draft = signal<PronunciationDraft>(EMPTY_DRAFT);
  readonly busy = signal(false);
  readonly duplicate = computed(this.isDuplicateDraft.bind(this));
  readonly canSubmit = computed(this.canSubmitDraft.bind(this));

  onTerm(event: Event): void {
    this.patch({ term: fieldValue(event) });
  }

  onPronunciation(event: Event): void {
    this.patch({ pronunciation: fieldValue(event) });
  }

  onNote(event: Event): void {
    this.patch({ note: fieldValue(event) });
  }

  onCaseSensitive(event: Event): void {
    this.patch({ caseSensitive: fieldChecked(event) });
  }

  async submit(): Promise<void> {
    if (!this.canSubmit() || this.busy()) return;
    this.busy.set(true);
    const created = await this.pronunciations.create(this.draft());
    this.busy.set(false);
    if (created) this.close();
  }

  close(): void {
    this.pronunciations.closeCreate();
    this.draft.set(EMPTY_DRAFT);
  }

  private patch(change: Partial<PronunciationDraft>): void {
    this.draft.update((draft) => ({ ...draft, ...change }));
  }

  private isDuplicateDraft(): boolean {
    return this.pronunciations.isDuplicate(this.draft());
  }

  private canSubmitDraft(): boolean {
    return this.pronunciations.canCreate(this.draft());
  }
}
