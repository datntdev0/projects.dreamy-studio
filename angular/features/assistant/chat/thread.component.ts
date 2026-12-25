import { ChangeDetectionStrategy, Component, effect, ElementRef, inject } from '@angular/core';
import { viewChild } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { AssistantActionAnswer, AssistantMessage } from '@services/models/assistant.models';
import { AssistantAction, AssistantSession } from '@services/models/assistant.models';
import { CoreModule } from '@shared/core.module';
import { formatStamp } from '@shared/utils/format';
import { openUrl } from '@tauri-apps/plugin-opener';

import { renderMarkdown } from '../assistant.rules';
import { AssistantService } from '../assistant.service';
import { AssistantCardsDictionaryAction } from '../cards/dictionary-action.component';
import { AssistantCardsLookbookAction } from '../cards/lookbook-action.component';
import { AssistantCardsScriptingAction } from '../cards/scripting-action.component';
import { AssistantCardsStorybookAction } from '../cards/storybook-action.component';
import { AssistantChatComposer } from './composer.component';
import { AssistantChatHeader } from './header.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-chat-thread',
  imports: [
    Button,
    Icon,
    CoreModule,
    AssistantCardsDictionaryAction,
    AssistantCardsLookbookAction,
    AssistantCardsScriptingAction,
    AssistantCardsStorybookAction,
    AssistantChatComposer,
    AssistantChatHeader,
  ],
  templateUrl: './thread.component.html',
  host: { 'data-testid': 'assistant-chat-thread', class: 'contents' },
})
export class AssistantChatThread {
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  readonly assistant = inject(AssistantService);
  private followKey = '';
  private readonly rendered = new Map<string, { text: string; html: string }>();

  constructor() {
    effect(this.followMessages.bind(this));
  }

  html(message: AssistantMessage): string {
    const cached = this.rendered.get(message.id);
    if (cached && cached.text === message.text) {
      return cached.html;
    }
    const html = renderMarkdown(message.text);
    this.rendered.set(message.id, { text: message.text, html });
    return html;
  }

  onTextClick(event: MouseEvent): void {
    const anchor = (event.target as HTMLElement | null)?.closest('a');
    if (!anchor) {
      return;
    }
    event.preventDefault();
    const href = anchor.getAttribute('href') ?? '';
    if (/^https?:\/\//i.test(href)) {
      void openUrl(href);
    }
  }

  timeOf(message: AssistantMessage): string {
    return formatStamp(message.createdAt).slice(11);
  }

  title(session: AssistantSession | null): string {
    return session?.title ?? this.assistant.pendingText() ?? '';
  }

  answer(action: AssistantAction, answer: AssistantActionAnswer): void {
    if (!this.assistant.sending()) {
      void this.assistant.answer(action, answer);
    }
  }

  remove(session: AssistantSession): void {
    void this.assistant.confirmDelete(session.id);
  }

  private followMessages(): void {
    const session = this.assistant.active();
    const pending = this.assistant.pendingText();
    const sending = this.assistant.sending();
    const key = `${session?.id ?? ''}:${session?.messages.length ?? 0}:${sending}:${pending ?? ''}`;
    if (key === this.followKey) {
      return;
    }
    this.followKey = key;
    setTimeout(this.reveal.bind(this, sending));
  }

  private reveal(toEnd: boolean): void {
    const element = this.scroller()?.nativeElement;
    if (!element) {
      return;
    }
    const replies = element.querySelectorAll<HTMLElement>(
      '[data-testid="assistant-message-assistant"]',
    );
    const last = replies.item(replies.length - 1);
    if (toEnd || !last) {
      element.scrollTop = element.scrollHeight;
      return;
    }
    element.scrollTop = last.offsetTop - element.offsetTop - 8;
  }
}
