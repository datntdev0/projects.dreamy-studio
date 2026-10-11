import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineSnapshot } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { PipelineCellState, PipelineEngine, PipelineScheduleBadge } from '../pipeline.models';
import { PipelineScheduleLevel } from '../pipeline.models';
import { kindEngines, PIPELINE_CELL_STATE_KEYS, PIPELINE_LEGEND } from '../pipeline.rules';
import { PIPELINE_RUN_MODE_ICONS, PIPELINE_RUN_MODE_KEYS } from '../pipeline.rules';
import { scheduleLevelsOf, subtaskTallyOf, tallyOf } from '../pipeline.rules';
import { PipelineService } from '../pipeline.service';
import { PipelineHistoryStep } from './step.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-history-steps',
  host: { 'data-testid': 'pipeline-history-steps', class: 'grid gap-sm min-w-0' },
  imports: [Icon, CoreModule, PipelineHistoryStep],
  templateUrl: './steps.component.html',
})
export class PipelineHistorySteps {
  private readonly pipelines = inject(PipelineService);
  private readonly languageService = inject(LanguageService);

  readonly pipeline = input.required<PipelineSnapshot>();
  readonly legend = PIPELINE_LEGEND;
  readonly schedule = computed(this.buildSchedule.bind(this));
  readonly engines = computed(this.buildEngines.bind(this));
  readonly stepCount = computed(this.buildStepCount.bind(this));
  readonly subtaskCount = computed(this.buildSubtaskCount.bind(this));

  legendKey(state: PipelineCellState): LanguageKey {
    return PIPELINE_CELL_STATE_KEYS[state];
  }

  private buildSchedule(): PipelineScheduleBadge[] {
    return scheduleLevelsOf(this.pipeline().kind).map(this.badgeOf.bind(this));
  }

  private badgeOf(level: PipelineScheduleLevel): PipelineScheduleBadge {
    const params = {
      noun: this.languageService.translate(level.nounKey),
      mode: this.languageService.translate(PIPELINE_RUN_MODE_KEYS[level.mode]),
      count: this.pipelines.maxTasks(),
    };
    const key: LanguageKey =
      level.mode === 'concurrent' ? 'pipeline.schedule.limited' : 'pipeline.schedule.level';
    return {
      text: this.languageService.translate(key, params),
      icon: PIPELINE_RUN_MODE_ICONS[level.mode],
    };
  }

  private buildEngines(): PipelineEngine[] {
    return kindEngines(this.pipeline().kind);
  }

  private buildStepCount(): string {
    const pipeline = this.pipeline();
    return this.pipelines.tallyText(tallyOf(pipeline), this.pipelines.stepNoun(pipeline.kind));
  }

  private buildSubtaskCount(): string {
    const pipeline = this.pipeline();
    const tally = subtaskTallyOf(pipeline);
    return tally ? this.pipelines.tallyText(tally, this.pipelines.subtaskNoun(pipeline.kind)) : '';
  }
}
