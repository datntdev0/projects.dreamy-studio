import { ChangeDetectionStrategy, Component, inject, viewChild } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { AssistantSessionSummary } from '../assistant.models';
import { scopeOfValue, scopeValue, shortStamp } from '../assistant.rules';
import { AssistantService } from '../assistant.service';
import { AssistantComposer } from './composer.component';
import { AssistantScopePicker } from './scope-picker.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-start',
  imports: [Icon, CoreModule, AssistantComposer, AssistantScopePicker],
  templateUrl: './start.component.html',
})
export class AssistantStart {
  private readonly composer = viewChild(AssistantComposer);

  readonly assistant = inject(AssistantService);

  scopeValue(): string {
    return scopeValue(this.assistant.draftScope());
  }

  choose(value: string): void {
    this.assistant.chooseScope(scopeOfValue(value));
    this.composer()?.focus();
  }

  stampOf(session: AssistantSessionSummary): string {
    return shortStamp(session.updatedAt, new Date());
  }
}
