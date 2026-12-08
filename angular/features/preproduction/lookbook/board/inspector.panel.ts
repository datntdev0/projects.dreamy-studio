import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { PromptContextService } from '@services/prompt-context.service';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { LookbookImagePipe } from '../_components/image.pipe';
import { LookbookContext, LookbookEngineId, LookbookVersion } from '../lookbook.models';
import { LookbookVersionNav } from '../lookbook.models';
import { activeVersion, LOOKBOOK_ENGINES, versionNav } from '../lookbook.rules';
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
  private readonly prompts = inject(PromptContextService);

  readonly projectId = input.required<number>();
  readonly noGroup = NO_GROUP;
  readonly ctx = computed(this.buildContext.bind(this));
  readonly version = computed(this.buildVersion.bind(this));
  readonly nav = computed(this.buildNav.bind(this));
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

  pickVersion(no: number | null): void {
    const { entry, variant } = this.ctx();
    if (entry && variant && no !== null) {
      this.lookbook.pickVersion(this.projectId(), entry.id, variant.id, no);
    }
  }

  deleteVersion(no: number): void {
    const { entry, variant } = this.ctx();
    if (entry && variant) {
      this.lookbook.deleteVersion(this.projectId(), entry.id, variant.id, no);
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

  private buildNav(): LookbookVersionNav | null {
    const variant = this.ctx().variant;
    return variant ? versionNav(variant) : null;
  }

  private buildEngineOptions(): PickerOption[] {
    return LOOKBOOK_ENGINES.map((engine) => ({
      value: engine.id,
      label: this.language.translate(engine.labelKey),
    }));
  }

  private buildStyleId(): string {
    return this.prompts.styleById(this.ctx().book.style).id;
  }

  private buildStyleOptions(): PickerOption[] {
    return this.prompts.styles().map((style) => ({ value: style.id, label: style.name }));
  }

  private buildGroupOptions(): PickerOption[] {
    const none = { value: NO_GROUP, label: this.language.translate('lookbook.group.none') };
    return [none, ...this.ctx().groups.map((group) => ({ value: group.id, label: group.name }))];
  }
}
