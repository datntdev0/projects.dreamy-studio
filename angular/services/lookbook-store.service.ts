import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { LookbookBook, LookbookGenerateRequest, LookbookImage } from './models/lookbook.models';
import { LookbookImportRequest, LookbookRandomRequest } from './models/lookbook.models';

@Injectable({ providedIn: 'root' })
export class LookbookStoreService {
  private readonly ipc = inject(DesktopIpcService);

  get(projectId: number): Promise<LookbookBook | null> {
    return this.ipc.invoke<LookbookBook | null>('lookbook_get', { projectId });
  }

  save(projectId: number, book: LookbookBook): Promise<void> {
    return this.ipc.invoke<void>('lookbook_save', { projectId, book });
  }

  generate(request: LookbookGenerateRequest): Promise<LookbookImage> {
    return this.ipc.invoke<LookbookImage>('lookbook_generate', { request });
  }

  random(request: LookbookRandomRequest): Promise<string> {
    return this.ipc.invoke<string>('lookbook_random', { request });
  }

  pick(): Promise<string | null> {
    return this.ipc.invoke<string | null>('lookbook_pick');
  }

  import(request: LookbookImportRequest): Promise<LookbookImage> {
    return this.ipc.invoke<LookbookImage>('lookbook_import', { request });
  }
}
