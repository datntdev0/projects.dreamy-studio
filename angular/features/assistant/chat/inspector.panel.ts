import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';

import { AssistantService } from '../assistant.service';
import { AssistantChatHistory } from './history.component';
import { AssistantChatStart } from './start.component';
import { AssistantChatThread } from './thread.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-chat-inspector-panel',
  imports: [AssistantChatThread, AssistantChatHistory, AssistantChatStart],
  templateUrl: './inspector.panel.html',
  host: { 'data-testid': 'assistant-chat-inspector-panel', class: 'contents' },
})
export class AssistantChatInspectorPanel implements OnInit {
  readonly assistant = inject(AssistantService);

  ngOnInit(): void {
    void this.prepare();
  }

  private async prepare(): Promise<void> {
    const fresh = !this.assistant.loaded();
    await this.assistant.ensureLoaded();
    if (fresh && this.assistant.view() === 'start' && this.assistant.active() === null) {
      this.assistant.chooseScope(this.assistant.contextScope());
    }
  }
}
