import { inject, Injectable } from '@angular/core';
import { EncoderService } from '@features/postproduction/videoeditor/encoder.service';
import { LookbookService } from '@features/preproduction/lookbook/lookbook.service';
import { AudiobookService } from '@features/production/audiobook/audiobook.service';
import { StoryboardTab } from '@features/storyboard/storyboard.models';
import { StoryboardService } from '@features/storyboard/storyboard.service';
import { TabsService } from '@layout/tabs.service';
import { narrationMediaId } from '@services/models/storybook.models';
import { WorkflowStepId, WorkflowTask } from '@services/models/workflow.models';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';

import { stepDef, taskChapterId } from './workflow.rules';

@Injectable({ providedIn: 'root' })
export class WorkflowNavigation {
  private readonly scripting = inject(ScriptingContextService);
  private readonly audiobook = inject(AudiobookService);
  private readonly storyboard = inject(StoryboardService);
  private readonly lookbook = inject(LookbookService);
  private readonly encoder = inject(EncoderService);
  private readonly tabs = inject(TabsService);

  async openTask(projectId: number, projectName: string, task: WorkflowTask): Promise<void> {
    await this.focusTask(projectId, task);
    this.tabs.openModule(projectId, projectName, stepDef(task.step).module);
  }

  private async focusTask(projectId: number, task: WorkflowTask): Promise<void> {
    if (task.step === 'lookbookVisual') {
      return this.focusEntry(projectId, task.scope.entryId);
    }
    const chapterId = taskChapterId(task);
    if (chapterId !== null) {
      await this.focusUnit(projectId, task.step, chapterId);
    }
  }

  private async focusUnit(
    projectId: number,
    step: WorkflowStepId,
    chapterId: string,
  ): Promise<void> {
    switch (step) {
      case 'lookbookDescription':
      case 'lookbookVisual':
        return;
      case 'script':
        return this.focusScript(projectId, chapterId);
      case 'voices':
      case 'audio':
        return this.focusAudiobook(projectId, chapterId);
      case 'beats':
        return this.focusStoryboard(projectId, chapterId, 'sketch');
      case 'images':
        return this.focusStoryboard(projectId, chapterId, 'hifi');
      case 'timeline':
        return this.focusTimeline(projectId, chapterId);
    }
  }

  private async focusEntry(projectId: number, entryId: string | null): Promise<void> {
    if (entryId !== null) {
      await this.lookbook.ensureLoaded(projectId);
      this.lookbook.selectEntry(projectId, entryId);
    }
  }

  private async focusScript(projectId: number, chapterId: string): Promise<void> {
    await this.scripting.ensureLoaded(projectId);
    this.scripting.selectUnit(projectId, chapterId);
  }

  private async focusAudiobook(projectId: number, chapterId: string): Promise<void> {
    await this.scripting.ensureLoaded(projectId);
    this.audiobook.selectUnit(projectId, chapterId);
  }

  private focusStoryboard(projectId: number, chapterId: string, tab: StoryboardTab): void {
    this.storyboard.selectChapter(projectId, chapterId);
    this.storyboard.selectTab(projectId, tab);
  }

  private async focusTimeline(projectId: number, chapterId: string): Promise<void> {
    await this.encoder.ensureLoaded(projectId);
    const mediaId = narrationMediaId(projectId, chapterId);
    const clip = this.encoder.timelineOf(projectId)?.clips.find((item) => item.mediaId === mediaId);
    if (clip) {
      this.encoder.select(projectId, clip.id);
      this.encoder.seek(projectId, clip.startMs);
    }
  }
}
