import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from '@components/icon';
import { PipelineCheck } from '@services/models/pipeline.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { PIPELINE_LAYER_KEYS } from '../pipeline.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-pipeline-checks',
  host: { 'data-testid': 'pipeline-checks', class: 'block' },
  imports: [Icon, CoreModule],
  templateUrl: './checks.component.html',
})
export class PipelineChecks {
  readonly checks = input.required<PipelineCheck[]>();

  layerKey(check: PipelineCheck): LanguageKey {
    return PIPELINE_LAYER_KEYS[check.layer];
  }

  scoreOf(check: PipelineCheck): string {
    return check.score === null ? '' : check.score.toFixed(2);
  }
}
