import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { untracked } from '@angular/core';
import { Combobox, ComboboxValue } from '@components/combobox';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { SketchAssetGroups, SketchAssets } from '../storyboard.hifi.models';
import { StoryboardHifiService } from '../storyboard.hifi.service';
import { AssetPick, SelectedScene, StoryboardContext } from '../storyboard.models';
import { StoryboardEngine } from '../storyboard.models';
import { StoryboardTab } from '../storyboard.models';
import { STORYBOARD_ENGINES } from '../storyboard.rules';
import { StoryboardService } from '../storyboard.service';
import { StoryboardHifiInspector } from './hifi-inspector.component';

function pickOf(change: ComboboxValue): AssetPick | null {
  return change.label ? { id: change.value, name: change.label } : null;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-inspector',
  host: { 'data-testid': 'storyboard-inspector' },
  imports: [Icon, Combobox, CoreModule, StoryboardHifiInspector],
  templateUrl: './inspector.component.html',
})
export class StoryboardInspector {
  private readonly storyboards = inject(StoryboardService);
  private readonly hifi = inject(StoryboardHifiService);
  private readonly language = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly engines = STORYBOARD_ENGINES;
  readonly tab = computed(this.buildTab.bind(this));
  readonly assets = computed(this.buildAssets.bind(this));

  constructor() {
    effect(this.ensureData.bind(this));
  }

  setEngine(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLSelectElement) {
      this.storyboards.setEngine(this.projectId(), target.value as StoryboardEngine);
    }
  }

  setSetting(selected: SelectedScene, change: ComboboxValue): void {
    this.storyboards.setSetting(this.projectId(), selected.scene.id, pickOf(change));
  }

  setOutfit(selected: SelectedScene, characterId: string, change: ComboboxValue): void {
    const projectId = this.projectId();
    this.storyboards.setOutfit(projectId, selected.scene.id, characterId, pickOf(change));
  }

  deselect(): void {
    this.storyboards.selectScene(this.projectId(), null);
  }

  private buildTab(): StoryboardTab {
    return this.storyboards.viewOf(this.projectId()).tab;
  }

  private buildAssets(): SketchAssets | null {
    const selected = this.ctx()?.activeScene;
    if (!selected) {
      return null;
    }
    const groups: SketchAssetGroups = {
      lookbook: this.language.translate('storyboard.inspector.groupLookbook'),
      knowledge: this.language.translate('storyboard.inspector.groupKnowledge'),
    };
    return this.hifi.sketchAssets(this.projectId(), selected.scene, groups);
  }

  private buildContext(): StoryboardContext | null {
    return this.storyboards.contextOf(this.projectId());
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(() => void this.hifi.ensureLoaded(projectId));
  }
}
