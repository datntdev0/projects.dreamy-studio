import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { LanguageService } from '@shared/language/language.service';

import { CANVAS_CATEGORIES, CANVAS_NODE_DEFS } from '../canvas.defs';
import { CanvasNodeDef } from '../canvas.models';
import { paletteMatches } from '../canvas.rules';
import { CanvasActions } from './canvas.actions';
import { clamp } from './canvas.geometry';
import { languageKey } from './canvas.labels';
import { CanvasSurface, PaletteRequest } from './canvas.surface';

interface PaletteRow {
  def: CanvasNodeDef;
  index: number;
}

interface PaletteGroup {
  id: string;
  labelKey: LanguageKey;
  rows: PaletteRow[];
}

const ANCHOR_SELECTOR = '[data-palette-anchor]';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-palette',
  host: { class: 'contents' },
  imports: [CoreModule],
  templateUrl: './palette.component.html',
})
export class CanvasPalette {
  protected readonly actions = inject(CanvasActions);
  private readonly surface = inject(CanvasSurface);
  private readonly language = inject(LanguageService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');

  readonly request = input.required<PaletteRequest>();
  readonly query = signal('');
  readonly active = signal(0);
  readonly groups = computed(this.buildGroups.bind(this));
  readonly order = computed(this.buildOrder.bind(this));

  constructor() {
    afterRenderEffect(this.reset.bind(this));
    afterRenderEffect(this.revealActive.bind(this));
  }

  label(key: string): LanguageKey {
    return languageKey(key);
  }

  setQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.active.set(0);
  }

  onKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      this.moveActive(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.pickActive();
    } else if (event.key === 'Escape') {
      this.surface.palette.set(null);
      this.surface.viewport?.focus();
    }
  }

  @HostListener('document:pointerdown', ['$event'])
  closeOnOutside(event: Event): void {
    const target = event.target;
    const inside = target instanceof Node && this.host.nativeElement.contains(target);
    const onAnchor = target instanceof Element && !!target.closest(ANCHOR_SELECTOR);
    if (!inside && !onAnchor) {
      this.surface.palette.set(null);
    }
  }

  private moveActive(delta: number): void {
    const last = Math.max(0, this.order().length - 1);
    this.active.set(clamp(this.active() + delta, 0, last));
  }

  private pickActive(): void {
    const def = this.order()[this.active()];
    if (def) {
      this.actions.addFromPalette(def.type);
    }
  }

  private reset(): void {
    this.request();
    untracked(this.clearSearch.bind(this));
    this.search().nativeElement.focus();
  }

  private clearSearch(): void {
    this.query.set('');
    this.active.set(0);
  }

  private revealActive(): void {
    this.active();
    this.groups();
    this.host.nativeElement
      .querySelector('.pal-row.is-active')
      ?.scrollIntoView({ block: 'nearest' });
  }

  private buildGroups(): PaletteGroup[] {
    const pending = this.request().pending;
    const query = this.query();
    const groups: PaletteGroup[] = [];
    let index = 0;
    for (const category of CANVAS_CATEGORIES) {
      const rows: PaletteRow[] = [];
      for (const def of CANVAS_NODE_DEFS) {
        const title = this.language.translate(languageKey(def.titleKey));
        if (def.category === category.id && paletteMatches(def, query, pending, title)) {
          rows.push({ def, index: index++ });
        }
      }
      if (rows.length) {
        groups.push({ id: category.id, labelKey: languageKey(category.labelKey), rows });
      }
    }
    return groups;
  }

  private buildOrder(): CanvasNodeDef[] {
    return this.groups().flatMap((group) => group.rows.map((row) => row.def));
  }
}
