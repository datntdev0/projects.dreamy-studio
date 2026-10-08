import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot, TaskStatus } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { PipelineCellState, PipelineEngine, PipelineTally } from '../pipeline.models';
import { PipelineTaskGroup } from '../pipeline.models';
import { kindEngines, kindIcon, kindKey, PIPELINE_CELL_ICONS } from '../pipeline.rules';
import { PIPELINE_CELL_STATES, PIPELINE_LEGEND, PIPELINE_STATUS_KEYS } from '../pipeline.rules';
import { isGrouped, PIPELINE_STEP_STATES, tallyOf, taskGroupsOf } from '../pipeline.rules';
import { PipelineHistoryChapter } from './chapter.component';
import { PipelineHistoryTask } from './task.component';

const COLUMNS: LanguageKey[] = [
  'pipeline.table.state',
  'pipeline.table.task',
  'pipeline.table.progress',
  'pipeline.table.checks',
  'pipeline.table.attempts',
  'pipeline.table.actions',
];

const GROUP_COLUMNS: LanguageKey[] = [
  'pipeline.table.state',
  'pipeline.table.task',
  'pipeline.table.progress',
  'pipeline.table.time',
  'pipeline.table.actions',
];

function invert(value: boolean): boolean {
  return !value;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-steps',
  host: { 'data-testid': 'pipeline-history-steps', class: 'block min-w-0' },
  imports: [Icon, CoreModule, PipelineHistoryChapter, PipelineHistoryTask],
  templateUrl: './steps.component.html',
})
export class PipelineHistorySteps {
  readonly pipeline = input.required<PipelineSnapshot>();
  readonly tally = computed(this.buildTally.bind(this));
  readonly grouped = computed(this.buildGrouped.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly columns = computed(this.buildColumns.bind(this));
  readonly doneGroups = computed(this.buildDoneGroups.bind(this));
  readonly legend = PIPELINE_LEGEND;
  readonly open = signal(true);
  readonly state = computed(this.buildState.bind(this));
  readonly engines = computed(this.buildEngines.bind(this));

  icon(): string {
    return kindIcon(this.pipeline().kind);
  }

  labelKey(): LanguageKey | null {
    return kindKey(this.pipeline().kind);
  }

  nodeIcon(): string {
    const state = this.state();
    return state === 'running' || state === 'queued' ? '' : PIPELINE_CELL_ICONS[state];
  }

  stateKey(): LanguageKey {
    return PIPELINE_STATUS_KEYS[this.pipeline().status];
  }

  legendKey(status: TaskStatus): LanguageKey {
    return PIPELINE_STATUS_KEYS[status];
  }

  legendState(status: TaskStatus): PipelineCellState {
    return PIPELINE_CELL_STATES[status];
  }

  toggle(): void {
    this.open.update(invert);
  }

  private buildState(): PipelineCellState {
    return PIPELINE_STEP_STATES[this.pipeline().status];
  }

  private buildTally(): PipelineTally {
    return tallyOf(this.pipeline());
  }

  private buildGrouped(): boolean {
    return isGrouped(this.pipeline().kind);
  }

  private buildGroups(): PipelineTaskGroup[] {
    return this.grouped() ? taskGroupsOf(this.pipeline()) : [];
  }

  private buildColumns(): LanguageKey[] {
    return this.grouped() ? GROUP_COLUMNS : COLUMNS;
  }

  private buildDoneGroups(): number {
    let done = 0;
    for (const group of this.groups()) {
      if (group.status === 'completed') {
        done += 1;
      }
    }
    return done;
  }

  private buildEngines(): PipelineEngine[] {
    return kindEngines(this.pipeline().kind);
  }
}
