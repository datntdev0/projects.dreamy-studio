import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { AssistantService } from '../assistant.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-chat-header',
  imports: [Button, Icon, CoreModule],
  templateUrl: './header.component.html',
  host: { 'data-testid': 'assistant-chat-header', class: 'contents' },
})
export class AssistantChatHeader {
  readonly assistant = inject(AssistantService);
  readonly newTestId = input.required<string>();
}
