import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { OnInit, signal, untracked } from '@angular/core';
import { Badge } from '@components/badge';
import { Icon } from '@components/icon';
import { TabOption, Tabs } from '@components/tabs';
import { SettingsDialogsService } from '@features/settings/settings.dialogs.service';
import { IntegrationContextService } from '@services/integration-context.service';
import { agentAssignmentOf } from '@services/models/integration.models';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { fieldValue } from '@shared/utils/dom';

import { ArtRecipeKind, ArtRecipeKindDef, ArtStyle, ArtStyleTab } from '../artstyle.models';
import { ART_RECIPE_KINDS, ART_STYLE_NAME_MAX, configuredCount } from '../artstyle.rules';
import { isEditable, isRecipeConfigured, parseTags, recipeOf } from '../artstyle.rules';
import { ArtStyleService } from '../artstyle.service';
import { ArtRecipeEditor } from './recipe.component';

export interface AssistantProviderInfo {
  name: string;
  model: string;
}

const TAB_VALUES: ArtStyleTab[] = ['overview', ...ART_RECIPE_KINDS.map((item) => item.kind)];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-art-style-settings',
  imports: [ArtRecipeEditor, Badge, Icon, CoreModule, Tabs],
  templateUrl: './settings.component.html',
  host: { 'data-testid': 'art-style-settings' },
})
export class ArtStyleSettings implements OnInit {
  private readonly artStyles = inject(ArtStyleService);
  private readonly integration = inject(IntegrationContextService);
  private readonly settingsDialog = inject(SettingsDialogsService);
  private readonly language = inject(LanguageService);

  readonly kinds = ART_RECIPE_KINDS;
  readonly nameMax = ART_STYLE_NAME_MAX;
  readonly tab = signal<ArtStyleTab>('overview');
  readonly confirmingDelete = signal(false);
  readonly loading = this.artStyles.loading;
  readonly presets = computed(this.buildGroup.bind(this, 'preset'));
  readonly customs = computed(this.buildGroup.bind(this, 'custom'));
  readonly selected = computed(this.buildSelected.bind(this));
  readonly editable = computed(this.buildEditable.bind(this));
  readonly tabOptions = computed(this.buildTabOptions.bind(this));
  readonly assistant = computed(this.buildAssistant.bind(this));
  readonly recipeKind = computed(this.buildRecipeKind.bind(this));

  constructor() {
    effect(this.ensureSelection.bind(this));
  }

  ngOnInit(): void {
    void this.artStyles.ensureLoaded();
  }

  pick(event: Event): void {
    this.artStyles.select(fieldValue(event));
    this.confirmingDelete.set(false);
  }

  optionLabel(style: ArtStyle): string {
    return `${style.name} · ${configuredCount(style)}/${this.kinds.length}`;
  }

  onTab(value: string): void {
    this.tab.set(TAB_VALUES.find((item) => item === value) ?? 'overview');
  }

  openRecipe(kind: ArtRecipeKind): void {
    this.tab.set(kind);
  }

  recipeReady(style: ArtStyle, def: ArtRecipeKindDef): boolean {
    return isRecipeConfigured(recipeOf(style, def.kind));
  }

  async create(): Promise<void> {
    if (await this.artStyles.create()) {
      this.tab.set('overview');
    }
  }

  async duplicate(): Promise<void> {
    const style = this.selected();
    if (style && (await this.artStyles.duplicate(style.id))) {
      this.confirmingDelete.set(false);
    }
  }

  importFile(): void {
    void this.artStyles.importFile();
  }

  exportStyle(): void {
    const style = this.selected();
    if (style) {
      void this.artStyles.exportStyle(style.id);
    }
  }

  askDelete(): void {
    this.confirmingDelete.set(true);
  }

  cancelDelete(): void {
    this.confirmingDelete.set(false);
  }

  async confirmDelete(): Promise<void> {
    const style = this.selected();
    if (style && (await this.artStyles.remove(style.id))) {
      this.confirmingDelete.set(false);
    }
  }

  setName(event: Event): void {
    const name = fieldValue(event).slice(0, ART_STYLE_NAME_MAX);
    this.patchSelected({ name });
  }

  setDescription(event: Event): void {
    this.patchSelected({ description: fieldValue(event) });
  }

  setTags(event: Event): void {
    this.patchSelected({ tags: parseTags(fieldValue(event)) });
  }

  openAssistantSettings(): void {
    this.settingsDialog.selectSection('agents');
  }

  private patchSelected(patch: Partial<Pick<ArtStyle, 'name' | 'description' | 'tags'>>): void {
    const style = this.selected();
    if (style && isEditable(style)) {
      this.artStyles.patch(style.id, patch);
    }
  }

  private buildGroup(source: ArtStyle['source']): ArtStyle[] {
    return this.artStyles.sorted().filter((item) => item.source === source);
  }

  private buildSelected(): ArtStyle | null {
    return this.artStyles.find(this.artStyles.selectedId());
  }

  private buildEditable(): boolean {
    const style = this.selected();
    return !!style && isEditable(style);
  }

  private buildRecipeKind(): ArtRecipeKind | null {
    const tab = this.tab();
    return tab === 'overview' ? null : tab;
  }

  private buildTabOptions(): TabOption[] {
    const overview: TabOption = {
      value: 'overview',
      label: this.language.translate('artstyle.tab.overview'),
      icon: 'info',
    };
    const recipes = this.kinds.map((def) => ({
      value: def.kind,
      label: this.language.translate(def.labelKey),
      icon: def.icon,
    }));
    return [overview, ...recipes];
  }

  private buildAssistant(): AssistantProviderInfo | null {
    const assignment = agentAssignmentOf(
      this.integration.agentFeatures(),
      this.integration.agentProviders(),
      'assistant',
    );
    return assignment ? { name: assignment.provider.name, model: assignment.feature.model } : null;
  }

  private ensureSelection(): void {
    const styles = [...this.presets(), ...this.customs()];
    const selected = this.artStyles.selectedId();
    if (styles.length > 0 && !styles.some((item) => item.id === selected)) {
      untracked(() => this.artStyles.select(styles[0].id));
    }
  }
}
