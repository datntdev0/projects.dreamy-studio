import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldValue } from '@shared/utils/dom';

import { CanvasResourceSource } from '../canvas.models';
import { CanvasResourceOption, matchesQuery } from '../canvas.resources';
import { CanvasResourceService } from '../canvas.resources.service';
import { thumbStyle } from './outputs.rules';

export type CanvasResourcePickerMode = 'select' | 'insert';

const VISUAL_SOURCES: CanvasResourceSource[] = ['image', 'project'];

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-resource-picker',
  host: { 'data-testid': 'cv-resource-picker', class: 'cv-rp' },
  imports: [Icon, CoreModule],
  templateUrl: './resource-picker.component.html',
})
export class CanvasResourcePicker {
  private readonly resources = inject(CanvasResourceService);

  readonly source = input.required<CanvasResourceSource>();
  readonly value = input('');
  readonly inputId = input('');
  readonly mode = input<CanvasResourcePickerMode>('select');
  readonly picked = output<CanvasResourceOption | null>();

  readonly open = signal(false);
  readonly query = signal('');
  readonly current = computed(this.findCurrent.bind(this));
  readonly missing = computed(this.buildMissing.bind(this));
  readonly options = computed(this.buildOptions.bind(this));
  readonly visual = computed(this.buildVisual.bind(this));
  readonly searchKey = computed(this.buildSearchKey.bind(this));

  thumb(ref: string): string | null {
    return thumbStyle(this.resources.thumb(ref));
  }

  toggle(): void {
    this.open.set(!this.open());
    this.query.set('');
  }

  changeQuery(event: Event): void {
    this.query.set(fieldValue(event));
  }

  choose(option: CanvasResourceOption | null): void {
    this.picked.emit(option);
    this.open.set(false);
  }

  private findCurrent(): CanvasResourceOption | null {
    return this.mode() === 'select' ? (this.resources.find(this.value()) ?? null) : null;
  }

  private buildMissing(): boolean {
    return (
      this.mode() === 'select' &&
      !!this.value() &&
      !this.current() &&
      this.resources.loaded(this.source())
    );
  }

  private buildOptions(): CanvasResourceOption[] {
    const query = this.query();
    return this.resources.options(this.source()).filter((option) => matchesQuery(option, query));
  }

  private buildVisual(): boolean {
    return VISUAL_SOURCES.includes(this.source());
  }

  private buildSearchKey(): LanguageKey {
    return this.source() === 'project' ? 'canvas.resource.searchProject' : 'canvas.resource.search';
  }
}
