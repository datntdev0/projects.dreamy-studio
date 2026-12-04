import { ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { fieldValue } from '@shared/utils/dom';

import { AssistantService } from '../assistant.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-chat-composer',
  imports: [Button, Icon, CoreModule],
  templateUrl: './composer.component.html',
  host: { 'data-testid': 'assistant-chat-composer', class: 'contents' },
})
export class AssistantChatComposer {
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');

  readonly assistant = inject(AssistantService);

  focus(): void {
    this.field()?.nativeElement.focus();
  }

  onInput(event: Event): void {
    this.assistant.draft.set(fieldValue(event));
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void this.submit();
    }
  }

  async submit(): Promise<void> {
    const text = this.assistant.draft();
    if (text.trim() === '' || this.assistant.sending()) {
      return;
    }
    this.assistant.draft.set('');
    const sent = await this.assistant.send(text);
    if (!sent && this.assistant.draft() === '') {
      this.assistant.draft.set(text);
    }
  }
}
