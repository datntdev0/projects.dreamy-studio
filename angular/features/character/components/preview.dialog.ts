import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { CoreModule } from '@shared/core.module';

import { CharacterDialogsService } from '../character.dialogs.service';
import { SheetTarget } from '../character.models';
import { activeSheet, findTarget } from '../character.rules';
import { CharacterService } from '../character.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-character-preview-dialog',
  host: { 'data-testid': 'character-preview-dialog', class: 'contents' },
  imports: [CoreModule],
  templateUrl: './preview.dialog.html',
})
export class CharacterPreviewDialog {
  private readonly characters = inject(CharacterService);
  private readonly dialogs = inject(CharacterDialogsService);

  readonly target = computed(this.buildTarget.bind(this));
  readonly source = computed(this.buildSource.bind(this));

  close(): void {
    this.dialogs.close();
  }

  private buildTarget(): SheetTarget | null {
    const state = this.dialogs.stateOf('preview');
    const book = state ? this.characters.bookOf(state.projectId) : null;
    const ref = state?.refs[0];
    return book && ref ? findTarget(book, ref) : null;
  }

  private buildSource(): string | null {
    const outfit = this.target()?.outfit;
    const sheet = outfit ? activeSheet(outfit) : null;
    return sheet ? this.characters.sheetUrl(sheet) : null;
  }
}
