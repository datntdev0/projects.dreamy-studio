import { ChangeDetectionStrategy, Component, inject, viewChild } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { AssistantSessionSummary } from '@services/models/assistant.models';
import { CoreModule } from '@shared/core.module';

import { scopeOfValue, scopeValue, shortStamp } from '../assistant.rules';
import { AssistantService } from '../assistant.service';
import { AssistantChatComposer } from './composer.component';
import { AssistantChatScopePicker } from './scope-picker.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-chat-start',
  imports: [Button, Icon, CoreModule, AssistantChatComposer, AssistantChatScopePicker],
  templateUrl: './start.component.html',
  host: { 'data-testid': 'assistant-chat-start', class: 'contents' },
})
export class AssistantChatStart {
  private readonly composer = viewChild(AssistantChatComposer);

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
