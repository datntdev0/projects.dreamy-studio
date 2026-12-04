import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  untracked,
} from '@angular/core';

import { AudiobookToolbar } from '../_components/toolbar.component';
import { AudiobookContext } from '../audiobook.models';
import { AudiobookService } from '../audiobook.service';
import { AudiobookProductionBanners } from './banners.component';
import { AudiobookProductionList } from './list.component';
import { AudiobookProductionPlayer } from './player.component';
import { AudiobookProductionRail } from './rail.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-production-panel',
  host: { 'data-testid': 'audiobook-production-panel', class: 'contents' },
  imports: [
    AudiobookToolbar,
    AudiobookProductionRail,
    AudiobookProductionBanners,
    AudiobookProductionList,
    AudiobookProductionPlayer,
  ],
  templateUrl: './container.panel.html',
})
export class AudiobookProductionPanel {
  private readonly audiobook = inject(AudiobookService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));

  constructor() {
    effect(this.ensureData.bind(this));
    effect(this.watchGoto.bind(this));
  }

  private buildContext(): AudiobookContext | null {
    return this.audiobook.contextOf(this.projectId());
  }

  private ensureData(): void {
    const projectId = this.projectId();
    untracked(this.audiobook.open.bind(this.audiobook, projectId));
  }

  private watchGoto(): void {
    const goto = this.ctx()?.view.goto;
    if (goto) {
      untracked(this.scheduleGoto.bind(this));
    }
  }

  private scheduleGoto(): void {
    const id = this.audiobook.consumeGoto(this.projectId());
    if (id) {
      afterNextRender(this.scrollToSegment.bind(this, id), { injector: this.injector });
    }
  }

  private scrollToSegment(id: string): void {
    this.host.nativeElement
      .querySelector(`.ab-seg[data-id="${id}"]`)
      ?.scrollIntoView({ block: 'center' });
  }
}
