import { afterRenderEffect, ChangeDetectionStrategy, Component, DestroyRef } from '@angular/core';
import { ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';

import { TipPoint, TipRequest } from './tooltip-layer.models';
import { tipAnchor, tipPoint, tipRequest } from './tooltip-layer.rules';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-tooltip-layer',
  host: { 'data-testid': 'tooltip-layer' },
  templateUrl: './tooltip-layer.component.html',
})
export class TooltipLayer {
  private readonly bubble = viewChild<ElementRef<HTMLElement>>('bubble');
  private readonly hideListener = this.hide.bind(this);
  private anchor: HTMLElement | null = null;

  readonly request = signal<TipRequest | null>(null);
  readonly point = signal<TipPoint | null>(null);

  constructor() {
    afterRenderEffect(this.place.bind(this));
    window.addEventListener('scroll', this.hideListener, true);
    inject(DestroyRef).onDestroy(this.stopListening.bind(this));
  }

  @HostListener('document:mouseover', ['$event'])
  show(event: MouseEvent): void {
    const anchor = event.buttons === 0 ? tipAnchor(event.target) : null;
    if (anchor === this.anchor) {
      return;
    }
    this.anchor = anchor;
    this.point.set(null);
    this.request.set(anchor ? tipRequest(anchor) : null);
  }

  @HostListener('document:mouseout', ['$event'])
  leave(event: MouseEvent): void {
    const next = event.relatedTarget;
    if (this.anchor && !(next instanceof Node && this.anchor.contains(next))) {
      this.hide();
    }
  }

  @HostListener('document:pointerdown')
  @HostListener('document:wheel')
  @HostListener('document:keydown')
  @HostListener('window:blur')
  hide(): void {
    this.anchor = null;
    this.request.set(null);
    this.point.set(null);
  }

  private place(): void {
    const request = this.request();
    const bubble = this.bubble()?.nativeElement;
    if (!request || !bubble) {
      return;
    }
    const next = tipPoint(request, bubble.offsetWidth, bubble.offsetHeight);
    const current = this.point();
    if (current?.left !== next.left || current?.top !== next.top) {
      this.point.set(next);
    }
  }

  private stopListening(): void {
    window.removeEventListener('scroll', this.hideListener, true);
  }
}
