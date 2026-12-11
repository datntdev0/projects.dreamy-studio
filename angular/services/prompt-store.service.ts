import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { BuiltinStyles, PromptDefault, PromptTemplatesFile } from './models/prompt.models';

@Injectable({ providedIn: 'root' })
export class PromptStoreService {
  private readonly ipc = inject(DesktopIpcService);

  defaultsGet(): Promise<PromptDefault[]> {
    return this.ipc.invoke<PromptDefault[]>('prompt_defaults_get');
  }

  stylesGet(): Promise<BuiltinStyles> {
    return this.ipc.invoke<BuiltinStyles>('prompt_styles_get');
  }

  templatesGet(): Promise<PromptTemplatesFile | null> {
    return this.ipc.invoke<PromptTemplatesFile | null>('prompt_templates_get');
  }

  templatesSave(file: PromptTemplatesFile): Promise<void> {
    return this.ipc.invoke<void>('prompt_templates_save', { file });
  }
}
