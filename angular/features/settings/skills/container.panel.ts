import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { TabOption, Tabs } from '@components/tabs';
import { SkillId } from '@services/models/skill.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { SkillTabDef } from '../settings.models';
import { SKILL_TABS } from '../settings.rules';
import { SkillsService } from '../settings.skills.service';
import { SettingsSkillsEditor } from './editor.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-skills-panel',
  imports: [Icon, CoreModule, SettingsSkillsEditor, Tabs],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'settings-skills-panel' },
})
export class SettingsSkillsPanel implements OnInit {
  private readonly language = inject(LanguageService);
  private readonly skills = inject(SkillsService);

  readonly skill = signal<SkillId>(SKILL_TABS[0].id);
  readonly tab = computed(this.buildTab.bind(this));
  readonly tabOptions = computed(this.buildTabOptions.bind(this));

  ngOnInit(): void {
    void this.skills.ensureLoaded();
  }

  onTab(value: string): void {
    this.skill.set(SKILL_TABS.find((item) => item.id === value)?.id ?? SKILL_TABS[0].id);
  }

  private buildTab(): SkillTabDef {
    return SKILL_TABS.find((item) => item.id === this.skill()) ?? SKILL_TABS[0];
  }

  private buildTabOptions(): TabOption[] {
    return SKILL_TABS.map(this.toTabOption.bind(this));
  }

  private toTabOption(tab: SkillTabDef): TabOption {
    return { value: tab.id, label: this.language.translate(tab.labelKey), icon: tab.icon };
  }
}
