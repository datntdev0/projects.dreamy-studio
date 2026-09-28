import { inject, Pipe, PipeTransform } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { isStaticImage, LOOKBOOK_MEDIA_SCHEME } from '../lookbook.rules';

@Pipe({ name: 'lookbookImage' })
export class LookbookImagePipe implements PipeTransform {
  private readonly ipc = inject(DesktopIpcService);

  transform(path: string): string {
    return isStaticImage(path) ? path : this.ipc.mediaUrl(LOOKBOOK_MEDIA_SCHEME, path);
  }
}
