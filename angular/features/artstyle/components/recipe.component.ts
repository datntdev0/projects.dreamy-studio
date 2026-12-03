import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { signal } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';
import { fieldValue } from '@shared/utils/dom';

import { ArtPreview, ArtRecipe, ArtRecipeKind, ArtRecipeKindDef } from '../artstyle.models';
import { ArtRecipePatch, ArtStyle } from '../artstyle.models';
import { ART_RECIPE_KINDS, emptyRecipe, isRecipeConfigured, kindDef } from '../artstyle.rules';
import { recipeOf, sampleInput, unknownVariables, variableToken } from '../artstyle.rules';
import { ArtStyleService } from '../artstyle.service';

type RecipeField = keyof ArtRecipePatch;

export interface SampleRow {
  name: string;
  value: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-art-recipe-editor',
  imports: [Icon, CoreModule],
  templateUrl: './recipe.component.html',
  host: { 'data-testid': 'art-recipe-editor' },
})
export class ArtRecipeEditor {
  private readonly artStyles = inject(ArtStyleService);
  private readonly language = inject(LanguageService);
  private readonly toasts = inject(ToastService);

  readonly artStyle = input.required<ArtStyle>();
  readonly kind = input.required<ArtRecipeKind>();
  readonly editable = input(false);
  readonly openKind = output<ArtRecipeKind>();

  readonly frameOpen = signal(false);
  readonly sampleOpen = signal(false);
  readonly def = computed(this.buildDef.bind(this));
  readonly recipe = computed(this.buildRecipe.bind(this));
  readonly configured = computed(this.buildConfigured.bind(this));
  readonly unknown = computed(this.buildUnknown.bind(this));
  readonly sources = computed(this.buildSources.bind(this));
  readonly samples = computed(this.buildSamples.bind(this));
  readonly preview = computed(this.buildPreview.bind(this));
  readonly prefix = computed(this.buildPrefix.bind(this));

  setField(field: RecipeField, event: Event): void {
    if (this.editable()) {
      this.artStyles.patchRecipe(this.artStyle().id, this.kind(), { [field]: fieldValue(event) });
    }
  }

  insertVariable(name: string, area: HTMLTextAreaElement): void {
    if (!this.editable()) {
      return;
    }
    area.focus();
    area.setRangeText(variableToken(name), area.selectionStart, area.selectionEnd, 'end');
    this.artStyles.patchRecipe(this.artStyle().id, this.kind(), { instruction: area.value });
  }

  copyFrom(from: ArtRecipeKind): void {
    this.artStyles.copyRecipe(this.artStyle().id, from, this.kind());
  }

  clear(): void {
    this.artStyles.clearRecipe(this.artStyle().id, this.kind());
  }

  toggleFrame(): void {
    this.frameOpen.update((value) => !value);
  }

  toggleSample(): void {
    this.sampleOpen.update((value) => !value);
  }

  run(): void {
    const request = {
      styleId: this.artStyle().id,
      kind: this.kind(),
      input: sampleInput(this.kind()),
    };
    void this.artStyles.preview(request);
  }

  async copyPrompt(): Promise<void> {
    const prompt = this.preview().result?.prompt;
    if (!prompt) {
      return;
    }
    try {
      await navigator.clipboard.writeText(prompt);
      this.toasts.show(this.language.translate('artstyle.preview.copied'));
    } catch {
      this.toasts.show(this.language.translate('artstyle.preview.copyFailed'), 'danger');
    }
  }

  token(name: string): string {
    return variableToken(name);
  }

  private buildDef(): ArtRecipeKindDef {
    return kindDef(this.kind());
  }

  private buildRecipe(): ArtRecipe {
    return recipeOf(this.artStyle(), this.kind()) ?? emptyRecipe(this.kind());
  }

  private buildConfigured(): boolean {
    return isRecipeConfigured(this.recipe());
  }

  private buildUnknown(): string[] {
    return unknownVariables(this.recipe());
  }

  private buildSources(): ArtRecipeKindDef[] {
    const style = this.artStyle();
    return ART_RECIPE_KINDS.filter(
      (def) => def.kind !== this.kind() && isRecipeConfigured(recipeOf(style, def.kind)),
    );
  }

  private buildSamples(): SampleRow[] {
    return Object.entries(sampleInput(this.kind())).map(([name, value]) => ({ name, value }));
  }

  private buildPreview(): ArtPreview {
    return this.artStyles.previewOf(this.artStyle().id, this.kind());
  }

  private buildPrefix(): string {
    return `art-recipe-${this.kind()}`;
  }
}
