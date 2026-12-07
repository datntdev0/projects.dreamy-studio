import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { StoryboardDialogsService } from '../storyboard.dialogs.service';
import { FrameCell, StoryboardContext, StoryboardFrame } from '../storyboard.models';
import { StoryboardFrameRef, StoryboardScene } from '../storyboard.models';
import { frameCells, hasDescription, SHEET_PANELS } from '../storyboard.rules';
import { SceneTask, StoryboardService, taskKey } from '../storyboard.service';

export function sceneTitleId(sceneId: string): string {
  return `sb-title-${sceneId}`;
}

function valueOf(event: Event): string {
  const target = event.target;
  return target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement
    ? target.value
    : '';
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-scene',
  host: { 'data-testid': 'storyboard-scene', class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './scene.component.html',
})
export class StoryboardSceneCard {
  private readonly storyboards = inject(StoryboardService);
  private readonly dialogs = inject(StoryboardDialogsService);

  readonly ctx = input.required<StoryboardContext>();
  readonly scene = input.required<StoryboardScene>();
  readonly no = input.required<string>();
  readonly rendering = computed(this.isBusy.bind(this, 'render'));
  readonly cutting = computed(this.isBusy.bind(this, 'cut'));
  readonly cells = computed(this.buildCells.bind(this));
  readonly canRender = computed(this.buildCanRender.bind(this));
  readonly titleId = computed(this.buildTitleId.bind(this));
  readonly descriptionId = computed(this.buildDescriptionId.bind(this));
  readonly promptId = computed(this.buildPromptId.bind(this));
  readonly canBuildPrompt = computed(this.buildCanBuildPrompt.bind(this));
  readonly total = SHEET_PANELS;

  editTitle(event: Event): void {
    this.storyboards.editTitle(this.ctx().projectId, this.scene().id, valueOf(event).trim());
  }

  editDescription(event: Event): void {
    this.storyboards.editDescription(this.ctx().projectId, this.scene().id, valueOf(event));
  }

  editPrompt(event: Event): void {
    this.storyboards.editPrompt(this.ctx().projectId, this.scene().id, valueOf(event));
  }

  buildPrompt(): void {
    void this.storyboards.generatePrompt(this.ctx().projectId, this.scene().id);
  }

  remove(): void {
    void this.storyboards.removeScene(this.ctx().projectId, this.scene().id);
  }

  render(): void {
    void this.storyboards.render(this.ctx().projectId, this.scene().id);
  }

  cut(): void {
    void this.storyboards.cut(this.ctx().projectId, this.scene().id);
  }

  select(frame: StoryboardFrame): void {
    this.storyboards.selectFrame(this.ctx().projectId, this.refOf(frame));
  }

  preview(frame: StoryboardFrame): void {
    this.select(frame);
    this.dialogs.openPreview(this.ctx().projectId, this.refOf(frame));
  }

  isSelected(frame: StoryboardFrame): boolean {
    const selected = this.ctx().selected;
    return selected?.scene.id === this.scene().id && selected.frame.index === frame.index;
  }

  frameUrl(frame: StoryboardFrame): string {
    return this.storyboards.mediaUrl(frame.path);
  }

  trackCell(_: number, cell: FrameCell): string {
    return `${cell.index}:${cell.state}`;
  }

  private refOf(frame: StoryboardFrame): StoryboardFrameRef {
    return { sceneId: this.scene().id, index: frame.index };
  }

  private isBusy(task: SceneTask): boolean {
    return this.ctx().busy.includes(taskKey(task, this.scene().id));
  }

  private buildCells(): FrameCell[] {
    return frameCells(this.scene(), this.rendering());
  }

  private buildCanRender(): boolean {
    return hasDescription(this.scene()) && !this.rendering();
  }

  private buildCanBuildPrompt(): boolean {
    return hasDescription(this.scene()) && !this.rendering();
  }

  private buildPromptId(): string {
    return `sb-prompt-${this.scene().id}`;
  }

  private buildTitleId(): string {
    return sceneTitleId(this.scene().id);
  }

  private buildDescriptionId(): string {
    return `sb-description-${this.scene().id}`;
  }
}
