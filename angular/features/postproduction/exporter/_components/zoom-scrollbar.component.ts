import { ChangeDetectionStrategy, Component, ElementRef, input, output } from '@angular/core';
import { signal, viewChild } from '@angular/core';
import { CoreModule } from '@shared/core.module';

import { ExporterZoomEdge, ExporterZoomRange, ExporterZoomResize } from '../exporter.models';
import { capturePointer } from '../exporter.pointer';

type ZoomPart = ExporterZoomEdge | 'pan';

interface ZoomDrag {
  part: ZoomPart;
  point: number;
  range: ExporterZoomRange;
}

const THUMB_MIN_PX = 40;
const SPAN_MIN = 0.00001;
const KEY_STEP = 0.1;
const EDGES: ExporterZoomEdge[] = ['start', 'end'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function shifted(range: ExporterZoomRange, start: number): ExporterZoomRange {
  const span = range.end - range.start;
  const next = clamp(start, 0, 1 - span);
  return { start: next, end: next + span };
}

function stretched(
  range: ExporterZoomRange,
  edge: ExporterZoomEdge,
  delta: number,
): ExporterZoomRange {
  return edge === 'start'
    ? { ...range, start: clamp(range.start + delta, 0, range.end - SPAN_MIN) }
    : { ...range, end: clamp(range.end + delta, range.start + SPAN_MIN, 1) };
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-exporter-zoom-scrollbar',
  host: {
    'data-testid': 'exporter-zoom-scrollbar',
    class: 'exp-zoombar',
    '[class.is-vertical]': 'isVertical()',
    '[style.--exp-zoom-start]': 'range().start',
    '[style.--exp-zoom-span]': 'range().end - range().start',
    '[style.--exp-thumb-min.px]': 'thumbMin',
  },
  imports: [CoreModule],
  templateUrl: './zoom-scrollbar.component.html',
})
export class ExporterZoomScrollbar {
  private readonly rail = viewChild.required<ElementRef<HTMLElement>>('rail');

  readonly controls = input.required<string>();
  readonly hint = input('');
  readonly label = input.required<string>();
  readonly orientation = input<'horizontal' | 'vertical'>('horizontal');
  readonly range = input.required<ExporterZoomRange>();
  readonly fitted = output<void>();
  readonly grabbed = output<void>();
  readonly panned = output<number>();
  readonly resized = output<ExporterZoomResize>();
  readonly dragging = signal(false);
  readonly edges = EDGES;
  readonly thumbMin = THUMB_MIN_PX;
  private drag: ZoomDrag | null = null;

  end(): void {
    this.drag = null;
    this.dragging.set(false);
  }

  grab(part: ZoomPart, event: PointerEvent): void {
    event.stopPropagation();
    if (event.button === 0) {
      this.begin(part, this.range(), event);
    }
  }

  isVertical(): boolean {
    return this.orientation() === 'vertical';
  }

  jump(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    const rect = this.rail().nativeElement.getBoundingClientRect();
    const offset = this.pointOf(event) - (this.isVertical() ? rect.top : rect.left);
    const range = this.range();
    const center = (offset - THUMB_MIN_PX / 2) / this.travel();
    const next = shifted(range, center - (range.end - range.start) / 2);
    this.begin('pan', next, event);
    this.panned.emit(next.start);
  }

  move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    const delta = (this.pointOf(event) - drag.point) / this.travel();
    if (drag.part === 'pan') {
      this.panned.emit(shifted(drag.range, drag.range.start + delta).start);
    } else {
      this.resized.emit({ edge: drag.part, range: stretched(drag.range, drag.part, delta) });
    }
  }

  panByKey(event: KeyboardEvent): void {
    const range = this.range();
    const edges: Record<string, number> = { Home: 0, End: 1 };
    const step = this.keyDelta(event.key);
    if (step === 0 && !(event.key in edges)) {
      return;
    }
    event.preventDefault();
    this.panned.emit(shifted(range, edges[event.key] ?? range.start + step).start);
  }

  percent(ratio: number): number {
    return Math.round(ratio * 100);
  }

  resizeByKey(edge: ExporterZoomEdge, event: KeyboardEvent): void {
    event.stopPropagation();
    const step = this.keyDelta(event.key);
    if (step !== 0) {
      event.preventDefault();
      this.grabbed.emit();
      this.resized.emit({ edge, range: stretched(this.range(), edge, step) });
    }
  }

  private begin(part: ZoomPart, range: ExporterZoomRange, event: PointerEvent): void {
    capturePointer(event.currentTarget as HTMLElement, event.pointerId);
    this.drag = { part, point: this.pointOf(event), range };
    this.dragging.set(true);
    this.grabbed.emit();
  }

  private keyDelta(key: string): number {
    const [back, forward] = this.isVertical()
      ? ['ArrowUp', 'ArrowDown']
      : ['ArrowLeft', 'ArrowRight'];
    const direction = key === back ? -1 : key === forward ? 1 : 0;
    const range = this.range();
    return direction * KEY_STEP * (range.end - range.start);
  }

  private pointOf(event: PointerEvent): number {
    return this.isVertical() ? event.clientY : event.clientX;
  }

  private travel(): number {
    const rail = this.rail().nativeElement;
    const length = this.isVertical() ? rail.clientHeight : rail.clientWidth;
    return Math.max(1, length - THUMB_MIN_PX);
  }
}
