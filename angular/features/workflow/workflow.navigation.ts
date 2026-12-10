import { inject, Injectable } from '@angular/core';
import { EncoderService } from '@features/postproduction/videoeditor/encoder.service';
import { AudiobookService } from '@features/production/audiobook/audiobook.service';
import { StoryboardTab } from '@features/storyboard/storyboard.models';
import { StoryboardService } from '@features/storyboard/storyboard.service';
import { TabsService } from '@layout/tabs.service';
import { AudiobookMode } from '@services/models/audiobook.models';
import { narrationMediaId } from '@services/models/storybook.models';
import { WorkflowStepId } from '@services/models/workflow.models';
import { ScriptingContextService } from '@services/preproduction-scripting-context.service';

import { stepDef } from './workflow.rules';

@Injectable({ providedIn: 'root' })
export class WorkflowNavigation {
  private readonly scripting = inject(ScriptingContextService);
  private readonly audiobook = inject(AudiobookService);
  private readonly storyboard = inject(StoryboardService);
  private readonly encoder = inject(EncoderService);
  private readonly tabs = inject(TabsService);

  async openStep(
    projectId: number,
    projectName: string,
    step: WorkflowStepId,
    chapterId: string,
  ): Promise<void> {
    await this.focusUnit(projectId, step, chapterId);
    this.tabs.openModule(projectId, projectName, stepDef(step).module);
  }

  private async focusUnit(
    projectId: number,
    step: WorkflowStepId,
    chapterId: string,
  ): Promise<void> {
    switch (step) {
      case 'script':
        return this.focusScript(projectId, chapterId);
      case 'voices':
        return this.focusAudiobook(projectId, chapterId, 'voices');
      case 'audio':
        return this.focusAudiobook(projectId, chapterId, 'prod');
      case 'beats':
        return this.focusStoryboard(projectId, chapterId, 'sketch');
      case 'images':
        return this.focusStoryboard(projectId, chapterId, 'hifi');
      case 'timeline':
        return this.focusTimeline(projectId, chapterId);
    }
  }

  private async focusScript(projectId: number, chapterId: string): Promise<void> {
    await this.scripting.ensureLoaded(projectId);
    this.scripting.selectUnit(projectId, chapterId);
  }

  private async focusAudiobook(
    projectId: number,
    chapterId: string,
    mode: AudiobookMode,
  ): Promise<void> {
    await this.scripting.ensureLoaded(projectId);
    this.audiobook.selectUnit(projectId, chapterId);
    this.audiobook.setMode(projectId, mode);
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
