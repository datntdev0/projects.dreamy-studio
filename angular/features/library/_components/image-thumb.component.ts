import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { LibraryImage } from '@services/models/library.models';

import { LibraryImageService } from '../library.images.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-image-thumb',
  imports: [Icon],
  templateUrl: './image-thumb.component.html',
  host: { 'data-testid': 'library-image-thumb' },
})
export class LibraryImageThumb {
  private readonly images = inject(LibraryImageService);
  readonly image = input.required<LibraryImage>();
  readonly variant = input<'media' | 'row'>('media');
  readonly source = computed(this.resolveSource.bind(this));
  readonly background = computed(this.resolveBackground.bind(this));

  private resolveSource(): string {
    return this.images.thumb(this.image().id) ?? '';
  }

  private resolveBackground(): string {
    return `url("${this.source()}") center / cover no-repeat`;
  }
}
