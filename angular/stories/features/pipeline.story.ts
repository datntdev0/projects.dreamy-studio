import { Component, Input } from '@angular/core';
import { PipelineListPanel } from '@features/pipeline/list/container.panel';
import { type Meta, moduleMetadata, type StoryObj } from '@storybook/angular-vite';

import { CURRENT_WORKSPACE, withProviders, workspaceProvider } from './mocks';
import { mixedHistory, runningAnalysis, runningAudio, runningLarge } from './pipeline.fixtures';
import { runningPipeline, runningRender, runningStoryboard } from './pipeline.fixtures';
import { pipelineProvider, PipelineScenario } from './pipeline.mocks';

@Component({
  selector: 'app-pipeline-list-story',
  imports: [PipelineListPanel],
  template: `
    <div
      style="height: 100vh; display: flex; flex-direction: column; justify-content: flex-end; align-items: flex-start"
      data-testid="pipeline-list-story"
    >
      <section
        class="bottom flex flex-none flex-col relative bg-card border-t"
        [style.--bt-h.px]="height"
        [style.width]="width"
        data-testid="pipeline-list-story-panel"
      >
        <header class="bottom-head flex flex-none items-stretch gap-xs pr-xs pl-sm h-32 border-b">
          <button
            type="button"
            class="ins-tab is-active py-0 px-sm bg-none cursor-pointer text-label lh-none text-muted"
          >
            Pipelines
          </button>
          <button
            type="button"
            class="ins-tab py-0 px-sm bg-none cursor-pointer text-label lh-none text-muted"
          >
            Output
          </button>
        </header>
        <div class="flex-1 overflow-auto min-h-0"><app-pipeline-list-panel /></div>
      </section>
    </div>
  `,
})
class PipelineListStory {
  @Input() height = 340;
  @Input() width = '100%';
}

const ALL_RUNNING = [
  runningPipeline(),
  runningAnalysis(),
  runningAudio(),
  runningRender(),
  runningStoryboard(),
];

function providers(scenario: PipelineScenario) {
  return withProviders([
    pipelineProvider(scenario),
    workspaceProvider({ current: CURRENT_WORKSPACE }),
  ]);
}

function list(
  scenario: PipelineScenario,
  width = '100%',
  height = 340,
): StoryObj<PipelineListStory> {
  return {
    ...providers(scenario),
    render: () => ({
      props: { width, height },
      template: '<app-pipeline-list-story [width]="width" [height]="height" />',
    }),
  };
}

const meta: Meta<PipelineListStory> = {
  title: 'Features/Pipeline',
  component: PipelineListStory,
  decorators: [moduleMetadata({ imports: [PipelineListStory] })],
  parameters: { layout: 'fullscreen' },
};

export default meta;

export const Bottom: StoryObj<PipelineListStory> = list(
  { running: [...ALL_RUNNING, runningLarge()] },
  '100%',
  420,
);

export const BottomIdle: StoryObj<PipelineListStory> = list(
  { pipelines: mixedHistory() },
  '100%',
  300,
);
