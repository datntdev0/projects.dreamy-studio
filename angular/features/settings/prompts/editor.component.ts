import { ChangeDetectionStrategy, Component, computed, ElementRef, inject } from '@angular/core';
import { input, output, signal, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { SegmentOption, Segments } from '@components/segments';
import { PromptKindDef, PromptKindId, PromptTemplate } from '@services/models/prompt.models';
import { interpolate, promptKind, sampleValues } from '@services/models/prompt.models';
import { unknownVariables, variableToken } from '@services/models/prompt.models';
import { PromptContextService } from '@services/prompt-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { SettingsChoiceRows } from '../_components/choice-rows.component';
import { SettingsChoiceLabels, SettingsChoiceUsageLabels } from '../settings.models';

type PromptViewMode = 'edit' | 'preview';

const CHOICE_LABELS: SettingsChoiceLabels = {
  heading: 'settings.prompts.template',
  customHint: 'settings.prompts.template.customHint',
  builtinHint: 'settings.prompts.builtinNote',
  duplicate: 'settings.prompts.duplicate',
  rename: 'settings.prompts.rename',
  renameField: 'settings.prompts.renameField',
};

const USAGE_LABELS: SettingsChoiceUsageLabels = {
  heading: 'settings.prompts.active',
  hint: 'settings.prompts.active.hint',
  use: 'settings.prompts.use',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-prompts-editor',
  imports: [Icon, CoreModule, Picker, Segments, SettingsChoiceRows],
  templateUrl: './editor.component.html',
  host: { 'data-testid': 'settings-prompts-editor', class: 'contents' },
})
export class SettingsPromptsEditor {
  private readonly prompts = inject(PromptContextService);
  private readonly language = inject(LanguageService);
  private readonly bodyField = viewChild<ElementRef<HTMLTextAreaElement>>('bodyField');

  readonly kind = input.required<PromptKindId>();
  readonly kindOptions = input<PickerOption[]>([]);
  readonly kindChange = output<PromptKindId>();
  readonly mode = signal<PromptViewMode>('edit');
  readonly modeOptions = computed(this.buildModeOptions.bind(this));
  readonly choiceLabels = CHOICE_LABELS;
  readonly usageLabels = USAGE_LABELS;
  readonly viewedIds = signal<Partial<Record<PromptKindId, string>>>({});
  readonly def = computed(this.buildDef.bind(this));
  readonly template = computed(this.buildTemplate.bind(this));
  readonly options = computed(this.buildOptions.bind(this));
  readonly inUse = computed(this.buildInUse.bind(this));
  readonly editable = computed(this.buildEditable.bind(this));
  readonly unknownNames = computed(this.buildUnknownNames.bind(this));
  readonly preview = computed(this.buildPreview.bind(this));

  pickKind(value: string): void {
    const match = this.kindOptions().find((option) => option.value === value);
    if (match) {
      this.kindChange.emit(match.value as PromptKindId);
    }
  }

  setMode(value: string): void {
    this.mode.set(value === 'preview' ? 'preview' : 'edit');
  }

  select(id: string): void {
    this.setViewed(id);
  }

  use(): void {
    this.prompts.setActive(this.kind(), this.template().id);
  }

  duplicate(): void {
    const source = this.template();
    const name = this.language.translate('settings.prompts.copyName', { name: source.name });
    this.select(this.prompts.duplicate(this.kind(), source.id, name));
  }

  rename(name: string): void {
    this.prompts.rename(this.template().id, name);
  }

  remove(): void {
    this.prompts.remove(this.template().id);
    this.setViewed(undefined);
  }

  onBody(event: Event): void {
    this.prompts.updateBody(this.template().id, fieldValue(event));
  }

  insertVariable(key: string): void {
    const field = this.bodyField()?.nativeElement;
    if (!field || !this.editable()) {
      return;
    }
    const token = variableToken(key);
    const start = field.selectionStart;
    const caret = start + token.length;
    field.value = field.value.slice(0, start) + token + field.value.slice(field.selectionEnd);
    field.setSelectionRange(caret, caret);
    field.focus();
    this.prompts.updateBody(this.template().id, field.value);
  }

  tokenOf(key: string): string {
    return variableToken(key);
  }

  private buildModeOptions(): SegmentOption[] {
    return [
      { value: 'edit', label: this.language.translate('settings.prompts.mode.edit') },
      { value: 'preview', label: this.language.translate('settings.prompts.mode.preview') },
    ];
  }

  private setViewed(id: string | undefined): void {
    this.viewedIds.update((viewed) => ({ ...viewed, [this.kind()]: id }));
  }

  private buildDef(): PromptKindDef {
    return promptKind(this.kind());
  }

  private buildTemplate(): PromptTemplate {
    const kind = this.kind();
    return this.prompts.templateById(kind, this.viewedIds()[kind] ?? this.prompts.activeId(kind));
  }

  private buildOptions(): PickerOption[] {
    const kind = this.kind();
    const activeId = this.prompts.activeId(kind);
    const meta = this.language.translate('common.inUse');
    return this.prompts.templatesOf(kind).map((item) => ({
      value: item.id,
      label: item.name,
      icon: item.builtin ? 'lock' : undefined,
      meta: item.id === activeId ? meta : undefined,
    }));
  }

  private buildInUse(): boolean {
    return this.template().id === this.prompts.activeId(this.kind());
  }

  private buildEditable(): boolean {
    return !this.template().builtin;
  }

  private buildUnknownNames(): string {
    return unknownVariables(this.kind(), this.template().body).join(', ');
  }

  private buildPreview(): string {
    return interpolate(this.template().body, sampleValues(this.kind()));
  }
}
