import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { SkillDefault, SkillVersionsFile } from './models/skill.models';

@Injectable({ providedIn: 'root' })
export class SkillStoreService {
  private readonly ipc = inject(DesktopIpcService);

  defaultsGet(): Promise<SkillDefault[]> {
    return this.ipc.invoke<SkillDefault[]>('skill_defaults_get');
  }

  versionsGet(): Promise<SkillVersionsFile> {
    return this.ipc.invoke<SkillVersionsFile>('skill_versions_get');
  }

  versionsSave(file: SkillVersionsFile): Promise<void> {
    return this.ipc.invoke<void>('skill_versions_save', { file });
  }
}
