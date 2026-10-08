import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { signal } from '@angular/core';
import { PickerOption } from '@components/picker';
import { SKILL_DESCRIPTION_LIMIT, SkillId, SkillVersion } from '@services/models/skill.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { SettingsChoiceRows } from '../_components/choice-rows.component';
import { SettingsChoiceLabels, SettingsChoiceUsageLabels, SkillTabDef } from '../settings.models';
import { SkillsService } from '../settings.skills.service';

const CHOICE_LABELS: SettingsChoiceLabels = {
  heading: 'settings.skills.version',
  customHint: 'settings.skills.version.customHint',
  builtinHint: 'settings.skills.version.builtinHint',
  duplicate: 'settings.skills.duplicate',
  rename: 'settings.skills.rename',
  renameField: 'settings.skills.renameField',
};

const USAGE_LABELS: SettingsChoiceUsageLabels = {
  heading: 'settings.skills.active',
  hint: 'settings.skills.active.hint',
  use: 'settings.skills.use',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-skills-editor',
  imports: [CoreModule, SettingsChoiceRows],
  templateUrl: './editor.component.html',
  host: { 'data-testid': 'settings-skills-editor', class: 'contents' },
})
export class SettingsSkillsEditor {
  private readonly skills = inject(SkillsService);
  private readonly language = inject(LanguageService);

  readonly tab = input.required<SkillTabDef>();
  readonly choiceLabels = CHOICE_LABELS;
  readonly usageLabels = USAGE_LABELS;
  readonly descriptionLimit = SKILL_DESCRIPTION_LIMIT;
  readonly viewedIds = signal<Partial<Record<SkillId, string>>>({});
  readonly version = computed(this.buildVersion.bind(this));
  readonly options = computed(this.buildOptions.bind(this));
  readonly inUse = computed(this.buildInUse.bind(this));
  readonly editable = computed(this.buildEditable.bind(this));
  readonly descriptionLength = computed(this.buildDescriptionLength.bind(this));

  select(id: string): void {
    this.setViewed(id);
  }

  use(): void {
    this.skills.setActive(this.tab().id, this.version().id);
  }

  duplicate(): void {
    const source = this.version();
    const name = this.language.translate('settings.skills.copyName', { name: source.name });
    this.select(this.skills.duplicate(this.tab().id, source.id, name));
  }

  rename(name: string): void {
    this.skills.rename(this.version().id, name);
  }

  remove(): void {
    this.skills.remove(this.version().id);
    this.setViewed(undefined);
  }

  onDescription(event: Event): void {
    this.skills.update(this.version().id, { description: fieldValue(event) });
  }

  onContent(event: Event): void {
    this.skills.update(this.version().id, { content: fieldValue(event) });
  }

  private setViewed(id: string | undefined): void {
    this.viewedIds.update((viewed) => ({ ...viewed, [this.tab().id]: id }));
  }

  private buildVersion(): SkillVersion {
    const skill = this.tab().id;
    return this.skills.versionById(skill, this.viewedIds()[skill] ?? this.skills.activeId(skill));
  }

  private buildOptions(): PickerOption[] {
    const skill = this.tab().id;
    const activeId = this.skills.activeId(skill);
    const meta = this.language.translate('common.inUse');
    return this.skills.versionsOf(skill).map((item) => ({
      value: item.id,
      label: item.name,
      icon: item.builtin ? 'lock' : undefined,
      meta: item.id === activeId ? meta : undefined,
    }));
  }

  private buildInUse(): boolean {
    return this.version().id === this.skills.activeId(this.tab().id);
  }

  private buildEditable(): boolean {
    return !this.version().builtin;
  }

  private buildDescriptionLength(): number {
    return this.version().description.trim().length;
  }
}
