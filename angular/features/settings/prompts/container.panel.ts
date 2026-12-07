import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { PickerOption } from '@components/picker';
import { TabOption, Tabs } from '@components/tabs';
import { PromptKindDef, PromptKindId, PromptModuleId } from '@services/models/prompt.models';
import { promptKindsOf } from '@services/models/prompt.models';
import { PromptContextService } from '@services/prompt-context.service';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { SettingsPromptsEditor } from './editor.component';

const MODULES: PromptModuleId[] = ['storyboard', 'lookbook'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-prompts-panel',
  imports: [Icon, CoreModule, SettingsPromptsEditor, Tabs],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'settings-prompts-panel' },
})
export class SettingsPromptsPanel {
  private readonly language = inject(LanguageService);
  private readonly prompts = inject(PromptContextService);
  private readonly workspace = inject(WorkspaceContextService);

  readonly module = signal<PromptModuleId>('storyboard');
  readonly pickedKinds = signal<Partial<Record<PromptModuleId, PromptKindId>>>({});
  readonly tabOptions = computed(this.buildTabOptions.bind(this));
  readonly kinds = computed(this.buildKinds.bind(this));
  readonly kind = computed(this.buildKind.bind(this));
  readonly kindOptions = computed(this.buildKindOptions.bind(this));

  constructor() {
    effect(this.syncLoad.bind(this));
  }

  onTab(value: string): void {
    this.module.set(MODULES.find((item) => item === value) ?? 'storyboard');
  }

  selectKind(id: PromptKindId): void {
    this.pickedKinds.update((picked) => ({ ...picked, [this.module()]: id }));
  }

  private syncLoad(): void {
    this.workspace.current();
    void this.prompts.ensureLoaded();
  }

  private buildTabOptions(): TabOption[] {
    return [
      {
        value: 'storyboard',
        label: this.language.translate('settings.prompts.module.storyboard'),
        icon: 'frames',
      },
      {
        value: 'lookbook',
        label: this.language.translate('settings.prompts.module.lookbook'),
        icon: 'user',
      },
    ];
  }

  private buildKindOptions(): PickerOption[] {
    return this.kinds().map((def) => ({
      value: def.id,
      label: this.language.translate(def.labelKey),
      icon: def.icon,
    }));
  }

  private buildKinds(): PromptKindDef[] {
    return promptKindsOf(this.module());
  }

  private buildKind(): PromptKindId {
    const kinds = this.kinds();
    const picked = this.pickedKinds()[this.module()];
    return kinds.find((item) => item.id === picked)?.id ?? kinds[0].id;
  }
}
