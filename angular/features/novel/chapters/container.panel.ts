import { ChangeDetectionStrategy, Component, effect, inject, input } from '@angular/core';
import { untracked, viewChild } from '@angular/core';

import { NovelChaptersService } from '../novel.chapters.service';
import { NovelChapters } from './chapters.component';
import { NovelReader } from './reader.component';
import { NovelToolbar } from './toolbar.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-novel-container-panel',
  host: { class: 'contents' },
  imports: [NovelChapters, NovelReader, NovelToolbar],
  templateUrl: './container.panel.html',
})
export class NovelContainerPanel {
  readonly reader = inject(NovelChaptersService);
  readonly novelId = input.required<number>();
  readonly readerView = viewChild(NovelReader);

  constructor() {
    effect(this.syncNovel.bind(this));
  }

  async onBack(): Promise<void> {
    await this.readerView()?.flushWriting();
    this.reader.backToChapters(this.novelId());
  }

  async onJump(seq: number): Promise<void> {
    await this.readerView()?.goto(seq);
  }

  private syncNovel(): void {
    const id = this.novelId();
    untracked(this.ensureOpen.bind(this, id));
  }

  private ensureOpen(id: number): void {
    if (this.reader.novelId() !== id) {
      void this.reader.openNovel(id);
    }
  }
}
