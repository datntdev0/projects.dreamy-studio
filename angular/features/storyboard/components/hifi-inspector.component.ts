import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { Picker, PickerOption } from '@components/picker';
import { CoreModule } from '@shared/core.module';
import { LanguageService } from '@shared/language/language.service';

import { HifiContext, HifiDisplayStatus, HifiRefSlot } from '../storyboard.hifi.models';
import { HifiRender, HifiSelection } from '../storyboard.hifi.models';
import { HIFI_ROLE_KEYS, HIFI_STATUS, HifiStatusMeta } from '../storyboard.hifi.rules';
import { isHifiActive } from '../storyboard.hifi.rules';
import { StoryboardHifiService } from '../storyboard.hifi.service';
import { StoryboardEngine } from '../storyboard.models';
import { engineOptions } from '../storyboard.rules';
import { StoryboardService } from '../storyboard.service';

function textOf(event: Event): string {
  return event.target instanceof HTMLTextAreaElement ? event.target.value : '';
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-hifi-inspector',
  host: { 'data-testid': 'storyboard-hifi-inspector' },
  imports: [Icon, Picker, CoreModule],
  templateUrl: './hifi-inspector.component.html',
})
export class StoryboardHifiInspector {
  private readonly hifi = inject(StoryboardHifiService);
  private readonly storyboards = inject(StoryboardService);
  private readonly language = inject(LanguageService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly engine = computed(this.buildEngine.bind(this));
  readonly engineOptions = computed(this.buildEngineOptions.bind(this));
  readonly roleKeys = HIFI_ROLE_KEYS;
  readonly previewing = signal(false);

  meta(status: HifiDisplayStatus): HifiStatusMeta {
    return HIFI_STATUS[status];
  }

  busy(selection: HifiSelection): boolean {
    return isHifiActive(selection.row.state.status);
  }

  renderUrl(render: HifiRender): string {
    return this.hifi.imageUrl(render.path);
  }

  refUrl(slot: HifiRefSlot): string {
    return this.hifi.refUrl(slot);
  }

  openPreview(): void {
    this.previewing.set(true);
  }

  closePreview(): void {
    this.previewing.set(false);
  }

  deselect(): void {
    this.hifi.selectFrame(this.projectId(), null);
  }

  regenerate(selection: HifiSelection): void {
    void this.hifi.regenerate(this.projectId(), selection.row.key);
  }

  useRender(selection: HifiSelection, no: number): void {
    this.hifi.useRender(this.projectId(), selection.row.key, no);
  }

  resetRefs(selection: HifiSelection): void {
    this.hifi.resetRefs(this.projectId(), selection.row.key);
  }

  buildPrompt(selection: HifiSelection): void {
    void this.hifi.generatePrompt(this.projectId(), selection);
  }

  editPrompt(selection: HifiSelection, event: Event): void {
    this.hifi.editPrompt(this.projectId(), selection.row.key, textOf(event));
  }

  toggleRef(selection: HifiSelection, slot: HifiRefSlot): void {
    this.hifi.toggleRef(this.projectId(), selection.row.key, slot.key);
  }

  addRef(selection: HifiSelection, entryId: string): void {
    if (entryId) {
      this.hifi.addExtra(this.projectId(), selection.row.key, entryId);
    }
  }

  setEngine(engine: string): void {
    this.storyboards.setEngine(this.projectId(), engine as StoryboardEngine);
  }

  private buildContext(): HifiContext | null {
    return this.hifi.contextOf(this.projectId());
  }

  private buildEngineOptions(): PickerOption[] {
    return engineOptions((option) => this.language.translate(option.labelKey));
  }

  private buildEngine(): StoryboardEngine {
    return this.storyboards.boardOf(this.projectId())?.engine ?? 'flow';
  }
}
