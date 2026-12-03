import { ChangeDetectionStrategy, Component, effect, ElementRef, inject } from '@angular/core';
import { input, OnDestroy, output, signal, untracked, viewChild } from '@angular/core';
import { toNovelError } from '@services/models/novel.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { NovelChaptersService } from '../novel.chapters.service';
import { WriteSaver } from '../novel.models';
import { sameTexts, splitWrittenText } from '../novel.rules';

const AUTOSAVE_DELAY = 1200;
const BLOCKED_SHORTCUTS = ['b', 'i', 'u'];
const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'BLOCKQUOTE']);

function collectText(node: Node, parts: string[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    parts.push(node.textContent ?? '');
    return;
  }
  if (node.nodeName === 'BR') {
    parts.push('\n');
    return;
  }
  const block = BLOCK_TAGS.has(node.nodeName);
  if (block) {
    parts.push('\n');
  }
  for (const child of Array.from(node.childNodes)) {
    collectText(child, parts);
  }
  if (block) {
    parts.push('\n');
  }
}

function createParagraph(text: string): HTMLParagraphElement {
  const paragraph = document.createElement('p');
  paragraph.setAttribute('data-testid', 'novel-writer-para');
  if (text) {
    paragraph.textContent = text;
  } else {
    paragraph.appendChild(document.createElement('br'));
  }
  return paragraph;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-writer',
  imports: [CoreModule],
  templateUrl: './writer.component.html',
  host: { 'data-testid': 'novel-writer' },
})
export class NovelWriter implements OnDestroy {
  private readonly reader = inject(NovelChaptersService);
  private readonly languageService = inject(LanguageService);
  private readonly toasts = inject(ToastService);
  private readonly doc = viewChild<ElementRef<HTMLDivElement>>('doc');
  private key: string | null = null;
  private saver: WriteSaver | null = null;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: Promise<void> | null = null;

  readonly docKey = input.required<string>();
  readonly texts = input.required<string[]>();
  readonly save = input.required<WriteSaver>();
  readonly placeholderKey = input<LanguageKey>('novel.reader.write.placeholder');
  readonly blank = signal(false);
  readonly changed = output<void>();

  constructor() {
    effect(this.syncDoc.bind(this));
  }

  onInput(): void {
    this.dirty = true;
    this.reader.writeState.set('dirty');
    this.blank.set(this.readTexts().length === 0);
    this.schedule();
    this.changed.emit();
  }

  element(): HTMLElement | null {
    return this.doc()?.nativeElement ?? null;
  }

  onFocus(): void {
    document.execCommand('defaultParagraphSeparator', false, 'p');
  }

  onKeydown(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    const command = event.ctrlKey || event.metaKey;
    if (command && key === 's') {
      event.preventDefault();
      void this.flush();
    } else if (command && BLOCKED_SHORTCUTS.includes(key)) {
      event.preventDefault();
    } else if (key === 'enter' && event.shiftKey) {
      event.preventDefault();
      document.execCommand('insertParagraph');
    }
  }

  onPaste(event: ClipboardEvent): void {
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') ?? '';
    document.execCommand('insertText', false, text);
  }

  onBlur(): void {
    void this.flush();
  }

  async flush(): Promise<void> {
    this.clearTimer();
    if (this.pending) {
      await this.pending;
    }
    const saver = this.saver;
    if (!this.dirty || saver === null) {
      return;
    }
    this.dirty = false;
    this.pending = this.persist(saver, this.readTexts());
    await this.pending;
    this.pending = null;
  }

  ngOnDestroy(): void {
    void this.flush();
  }

  private async persist(saver: WriteSaver, texts: string[]): Promise<void> {
    this.reader.writeState.set('saving');
    try {
      await saver(texts);
      this.reader.writeState.set('saved');
    } catch (cause) {
      this.dirty = true;
      this.reader.writeState.set('failed');
      const detail = toNovelError(cause).detail;
      this.toasts.show(this.languageService.translate('novel.error.generic', { detail }), 'danger');
    }
  }

  private schedule(): void {
    this.clearTimer();
    this.timer = setTimeout(this.autosave.bind(this), AUTOSAVE_DELAY);
  }

  private autosave(): void {
    this.timer = null;
    void this.flush();
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private readTexts(): string[] {
    const element = this.doc()?.nativeElement;
    const parts: string[] = [];
    if (element) {
      collectText(element, parts);
    }
    return splitWrittenText(parts.join(''));
  }

  private syncDoc(): void {
    const element = this.doc()?.nativeElement;
    const key = this.docKey();
    const texts = this.texts();
    const saver = this.save();
    if (element) {
      untracked(this.fillDoc.bind(this, element, key, texts, saver));
    }
  }

  private fillDoc(element: HTMLDivElement, key: string, texts: string[], saver: WriteSaver): void {
    const fresh = this.key !== key;
    if (!fresh && (this.dirty || this.pending !== null || sameTexts(this.readTexts(), texts))) {
      return;
    }
    if (fresh) {
      this.reader.writeState.set('idle');
    }
    this.key = key;
    this.saver = saver;
    element.replaceChildren(...(texts.length > 0 ? texts : ['']).map(createParagraph));
    this.blank.set(texts.length === 0);
    this.changed.emit();
  }
}
