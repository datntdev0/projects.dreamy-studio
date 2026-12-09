import { ChangeDetectionStrategy, Component, input, model, signal } from '@angular/core';

const KEY_STEP = 10;
const KEY_STEP_LARGE = 40;

export type ResizerOrientation = 'vertical' | 'horizontal';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ds-resizer',
  host: { '[class.is-horizontal]': "orientation() === 'horizontal'" },
  templateUrl: './resizer.html',
})
export class Resizer {
  readonly size = model.required<number>();
  readonly min = input.required<number>();
  readonly max = input.required<number>();
  readonly initial = input.required<number>();
  readonly label = input('');
  readonly orientation = input<ResizerOrientation>('vertical');
  readonly inverted = input(false);
  readonly dragging = signal(false);
  private startPoint = 0;
  private startSize = 0;

  begin(event: PointerEvent): void {
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.startPoint = this.pointOf(event);
    this.startSize = this.size();
    this.dragging.set(true);
  }

  move(event: PointerEvent): void {
    if (this.dragging()) {
      this.apply(this.startSize + this.direction() * (this.pointOf(event) - this.startPoint));
    }
  }

  end(): void {
    this.dragging.set(false);
  }

  reset(): void {
    this.apply(this.initial());
  }

  handleKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const keys: Record<string, number> = this.isHorizontal()
      ? { ArrowDown: step, ArrowUp: -step }
      : { ArrowRight: step, ArrowLeft: -step };
    const delta = (keys[event.key] ?? 0) * this.direction();
    if (event.key === 'Home') {
      event.preventDefault();
      this.reset();
    } else if (delta) {
      event.preventDefault();
      this.apply(this.size() + delta);
    }
  }

  isHorizontal(): boolean {
    return this.orientation() === 'horizontal';
  }

  private pointOf(event: PointerEvent): number {
    return this.isHorizontal() ? event.clientY : event.clientX;
  }

  private direction(): number {
    return this.inverted() ? -1 : 1;
  }

  private apply(size: number): void {
    this.size.set(Math.max(this.min(), Math.min(this.max(), Math.round(size))));
  }
}
