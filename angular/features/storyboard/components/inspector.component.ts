import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { SketchAssets, SketchCastRow } from '../storyboard.hifi.models';
import { StoryboardHifiService } from '../storyboard.hifi.service';
import { AssetPick, SelectedScene, StoryboardContext } from '../storyboard.models';
import { StoryboardEngine } from '../storyboard.models';
import { StoryboardTab } from '../storyboard.models';
import { engineOptions, SHEET_PANELS } from '../storyboard.rules';
import { StoryboardService } from '../storyboard.service';
import { StoryboardHifiInspector } from './hifi-inspector.component';

function pickOf(options: PickerOption[], value: string): AssetPick | null {
  const option = value ? options.find((item) => item.value === value) : undefined;
  return option ? { id: option.value, name: option.label } : null;
}

function textOf(event: Event): string {
  return event.target instanceof HTMLTextAreaElement ? event.target.value : '';
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-inspector',
  host: { 'data-testid': 'storyboard-inspector' },
  imports: [Icon, Picker, CoreModule, StoryboardHifiInspector],
  templateUrl: './inspector.component.html',
})
export class StoryboardInspector {
  private readonly storyboards = inject(StoryboardService);
  private readonly hifi = inject(StoryboardHifiService);
  private readonly language = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly engineOptions = computed(this.buildEngineOptions.bind(this));
  readonly tab = computed(this.buildTab.bind(this));
  readonly assets = computed(this.buildAssets.bind(this));
  readonly rendering = computed(this.buildRendering.bind(this));
  readonly total = SHEET_PANELS;

  constructor() {
    effect(this.ensureData.bind(this));
  }

  setEngine(engine: string): void {
    this.storyboards.setEngine(this.projectId(), engine as StoryboardEngine);
  }

  editDescription(selected: SelectedScene, event: Event): void {
    this.storyboards.editDescription(this.projectId(), selected.scene.id, textOf(event));
  }

  setLocation(selected: SelectedScene, options: PickerOption[], value: string): void {
    this.storyboards.setSetting(this.projectId(), selected.scene.id, pickOf(options, value));
  }

  addCharacter(selected: SelectedScene, assets: SketchAssets, id: string): void {
    if (id && !assets.castIds.includes(id)) {
      this.setCast(selected, [...assets.castIds, id]);
    }
  }

  replaceCharacter(selected: SelectedScene, assets: SketchAssets, from: string, to: string): void {
    if (to && to !== from) {
      this.setCast(
        selected,
        assets.castIds.map((id) => (id === from ? to : id)),
      );
    }
  }

  removeCharacter(selected: SelectedScene, assets: SketchAssets, id: string): void {
    this.setCast(
      selected,
      assets.castIds.filter((item) => item !== id),
    );
  }

  setOutfit(selected: SelectedScene, row: SketchCastRow, value: string): void {
    const pick = pickOf(row.options, value);
    this.storyboards.setOutfit(this.projectId(), selected.scene.id, row.member.kbId, pick);
  }

  deselect(): void {
    this.storyboards.selectScene(this.projectId(), null);
  }

  private setCast(selected: SelectedScene, cast: string[]): void {
    this.storyboards.setSceneCast(this.projectId(), selected.scene.id, cast);
  }

  private buildEngineOptions(): PickerOption[] {
    return engineOptions((option) => this.language.translate(option.labelKey));
  }

  private buildRendering(): boolean {
    const selected = this.ctx()?.activeScene;
    return !!selected && this.storyboards.isBusy(this.projectId(), 'render', selected.scene.id);
  }

  private buildTab(): StoryboardTab {
    return this.storyboards.viewOf(this.projectId()).tab;
  }

  private buildAssets(): SketchAssets | null {
    const selected = this.ctx()?.activeScene;
    if (!selected) {
      return null;
    }
    const none = this.language.translate('storyboard.inspector.noPick');
    return this.hifi.sketchAssets(this.projectId(), selected.scene, none);
  }

  private buildContext(): StoryboardContext | null {
    return this.storyboards.contextOf(this.projectId());
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(() => void this.hifi.ensureLoaded(projectId));
  }
}
