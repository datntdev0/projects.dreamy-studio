import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { PickerOption } from '@components/picker';
import { DEFAULT_STYLE_ID, PromptStyle } from '@services/models/prompt.models';
import { PromptContextService } from '@services/prompt-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { SettingsChoiceRows } from '../_components/choice-rows.component';
import { SettingsChoiceLabels } from '../settings.models';

const CHOICE_LABELS: SettingsChoiceLabels = {
  heading: 'settings.styles.style',
  customHint: 'settings.styles.style.customHint',
  builtinHint: 'settings.styles.builtinNote',
  duplicate: 'settings.styles.duplicate',
  rename: 'settings.styles.rename',
  renameField: 'settings.styles.renameField',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-styles-editor',
  imports: [CoreModule, SettingsChoiceRows],
  templateUrl: './editor.component.html',
  host: { 'data-testid': 'settings-styles-editor', class: 'contents' },
})
export class SettingsStylesEditor {
  private readonly prompts = inject(PromptContextService);
  private readonly language = inject(LanguageService);

  readonly choiceLabels = CHOICE_LABELS;
  readonly viewedId = signal<string | null>(null);
  readonly style = computed(this.buildStyle.bind(this));
  readonly options = computed(this.buildOptions.bind(this));
  readonly editable = computed(this.buildEditable.bind(this));
  readonly preview = computed(this.buildPreview.bind(this));

  select(id: string): void {
    this.viewedId.set(id);
  }

  duplicate(): void {
    const source = this.style();
    const name = this.language.translate('settings.styles.copyName', { name: source.name });
    this.select(this.prompts.duplicateStyle(source.id, name));
  }

  rename(name: string): void {
    this.prompts.renameStyle(this.style().id, name);
  }

  remove(): void {
    this.prompts.removeStyle(this.style().id);
    this.viewedId.set(null);
  }

  onText(event: Event): void {
    this.prompts.updateStyle(this.style().id, { text: fieldValue(event) });
  }

  onAvoid(event: Event): void {
    this.prompts.updateStyle(this.style().id, { avoid: fieldValue(event) });
  }

  private buildStyle(): PromptStyle {
    return this.prompts.styleById(this.viewedId() ?? DEFAULT_STYLE_ID);
  }

  private buildOptions(): PickerOption[] {
    return this.prompts.styles().map((item) => ({
      value: item.id,
      label: item.name,
      icon: item.builtin ? 'lock' : undefined,
    }));
  }

  private buildEditable(): boolean {
    return !this.style().builtin;
  }

  private buildPreview(): string {
    const { text, avoid } = this.style();
    const key = avoid ? 'settings.styles.preview.line' : 'settings.styles.preview.noAvoid';
    return this.language.translate(key, { text, avoid });
  }
}
