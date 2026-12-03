import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { linkedSignal } from '@angular/core';
import { Icon } from '@components/icon';
import { toNovelError } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LibraryPickerItem } from '@shared/dialogs/library-picker.models';
import { LibraryPickerService } from '@shared/dialogs/library-picker.service';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue } from '@shared/utils/dom';

import { NovelTranslationService } from '../novel.translation.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-guidelines',
  imports: [CoreModule, Icon],
  templateUrl: './guidelines.component.html',
})
export class NovelGuidelines {
  private readonly languageService = inject(LanguageService);
  private readonly translation = inject(NovelTranslationService);
  private readonly toasts = inject(ToastService);
  private readonly picker = inject(LibraryPickerService);

  readonly novelId = input.required<number>();
  readonly guidelines = computed(this.buildGuidelines.bind(this));
  readonly draft = linkedSignal(this.guidelines);

  onDraft(event: Event): void {
    this.draft.set(fieldValue(event));
  }

  pickPrompt(): void {
    this.picker.open({
      kind: 'prompt',
      locked: true,
      eyebrow: this.languageService.translate('novel.translation.guide.title'),
      onPick: this.applyPrompt.bind(this),
    });
  }

  async save(prompt: string): Promise<void> {
    try {
      const changed = await this.translation.saveGuidelines(this.novelId(), prompt);
      this.announce(changed);
    } catch (cause) {
      const detail = toNovelError(cause).detail;
      this.toasts.show(this.languageService.translate('novel.error.generic', { detail }), 'danger');
    }
  }

  private announce(changed: boolean): void {
    if (!changed) {
      this.toasts.show(
        this.languageService.translate('novel.translation.guide.unchanged'),
        'warning',
      );
      return;
    }
    const count = this.translation.translatedCountOf(this.novelId());
    this.toasts.show(
      this.languageService.translate('novel.translation.guide.saved', { count }),
      'warning',
    );
  }

  private applyPrompt(item: LibraryPickerItem): void {
    const text = item.prompt?.text.trim();
    if (text) {
      this.draft.set(text);
    }
  }

  private buildGuidelines(): string {
    return this.translation.of(this.novelId()).guidelines;
  }
}
