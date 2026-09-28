import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { PROMPT_STYLES, styleById } from '@services/models/prompt.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { LookbookImagePipe } from '../_components/image.pipe';
import { LookbookContext, LookbookEngineId, LookbookVersion } from '../lookbook.models';
import { activeVersion, LOOKBOOK_ENGINES } from '../lookbook.rules';
import { LookbookService } from '../lookbook.service';

const NO_GROUP = '';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lookbook-board-inspector-panel',
  host: { 'data-testid': 'lookbook-board-inspector-panel', class: 'contents' },
  imports: [Icon, Picker, CoreModule, LookbookImagePipe],
  templateUrl: './inspector.panel.html',
})
export class LookbookBoardInspectorPanel {
  private readonly lookbook = inject(LookbookService);
  private readonly language = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly noGroup = NO_GROUP;
  readonly ctx = computed(this.buildContext.bind(this));
  readonly version = computed(this.buildVersion.bind(this));
  readonly engineOptions = computed(this.buildEngineOptions.bind(this));
  readonly styleId = computed(this.buildStyleId.bind(this));
  readonly styleOptions = computed(this.buildStyleOptions.bind(this));
  readonly groupOptions = computed(this.buildGroupOptions.bind(this));

  changeEngine(engine: string): void {
    this.lookbook.setEngine(this.projectId(), engine as LookbookEngineId);
  }

  changeStyle(style: string): void {
    this.lookbook.setStyle(this.projectId(), style);
  }

  rename(name: string): void {
    const entry = this.ctx().entry;
    if (entry) {
      this.lookbook.renameEntry(this.projectId(), entry.id, name);
    }
  }

  changeGroup(value: string): void {
    const entry = this.ctx().entry;
    if (entry) {
      this.lookbook.setEntryGroup(this.projectId(), entry.id, value === NO_GROUP ? null : value);
    }
  }

  describe(description: string): void {
    const entry = this.ctx().entry;
    if (entry) {
      this.lookbook.setDescription(this.projectId(), entry.id, description);
    }
  }

  resetDescription(): void {
    const entry = this.ctx().entry;
    if (entry) {
      this.lookbook.resetDescription(this.projectId(), entry.id);
    }
  }

  removeEntry(): void {
    const entry = this.ctx().entry;
    if (entry) {
      this.lookbook.removeEntry(this.projectId(), entry.id);
    }
  }

  private buildContext(): LookbookContext {
    return this.lookbook.contextOf(this.projectId());
  }

  private buildVersion(): LookbookVersion | null {
    const variant = this.ctx().variant;
    return variant ? activeVersion(variant) : null;
  }

  private buildEngineOptions(): PickerOption[] {
    return LOOKBOOK_ENGINES.map((engine) => ({
      value: engine.id,
      label: this.language.translate(engine.labelKey),
    }));
  }

  private buildStyleId(): string {
    return styleById(this.ctx().book.style).id;
  }

  private buildStyleOptions(): PickerOption[] {
    return PROMPT_STYLES.map((style) => ({
      value: style.id,
      label: this.language.translate(style.labelKey),
    }));
  }

  private buildGroupOptions(): PickerOption[] {
    const none = { value: NO_GROUP, label: this.language.translate('lookbook.group.none') };
    return [none, ...this.ctx().groups.map((group) => ({ value: group.id, label: group.name }))];
  }
}
