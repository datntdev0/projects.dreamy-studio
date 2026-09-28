import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CoreModule } from '@shared/core.module';

import { LookbookImagePipe } from '../_components/image.pipe';
import { LookbookDialogsService } from '../lookbook.dialogs.service';
import { LookbookEntry, LookbookVariant, LookbookVersion } from '../lookbook.models';
import { activeVersion } from '../lookbook.rules';
import { LookbookService } from '../lookbook.service';

interface PreviewSelection {
  variantId: string;
  no: number;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lookbook-preview-dialog',
  host: { 'data-testid': 'lookbook-preview-dialog', class: 'contents' },
  imports: [CoreModule, LookbookImagePipe],
  templateUrl: './preview.dialog.html',
})
export class LookbookPreviewDialog {
  private readonly lookbook = inject(LookbookService);
  private readonly dialogs = inject(LookbookDialogsService);
  private readonly selection = signal<PreviewSelection | null>(null);

  readonly entry = computed(this.buildEntry.bind(this));
  readonly variant = computed(this.buildVariant.bind(this));
  readonly version = computed(this.buildVersion.bind(this));
  readonly title = computed(this.buildTitle.bind(this));

  select(no: number): void {
    const variant = this.variant();
    if (variant) {
      this.selection.set({ variantId: variant.id, no });
    }
  }

  close(): void {
    this.dialogs.close();
  }

  private buildEntry(): LookbookEntry | null {
    const state = this.dialogs.preview();
    if (!state) {
      return null;
    }
    const entries = this.lookbook.bookOf(state.projectId).entries;
    return entries.find((entry) => entry.id === state.entryId) ?? null;
  }

  private buildVariant(): LookbookVariant | null {
    const variantId = this.dialogs.preview()?.variantId;
    return this.entry()?.variants.find((variant) => variant.id === variantId) ?? null;
  }

  private buildVersion(): LookbookVersion | null {
    const variant = this.variant();
    if (!variant) {
      return null;
    }
    const chosen = this.selection();
    const picked = chosen?.variantId === variant.id ? chosen.no : null;
    return variant.versions.find((item) => item.no === picked) ?? activeVersion(variant);
  }

  private buildTitle(): string {
    const entry = this.entry();
    const variant = this.variant();
    return entry && variant ? `${entry.name} · ${variant.name}` : '';
  }
}
