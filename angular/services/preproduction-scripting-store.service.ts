import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { CastMember, Script, ScriptUnit, WireScript, WireUnit } from './models/scripting.models';

@Injectable({ providedIn: 'root' })
export class ScriptingStoreService {
  private readonly ipc = inject(DesktopIpcService);

  scriptingGet(projectId: number): Promise<Script | null> {
    return this.ipc.invoke<Script | null>('preproduction_scripting_get', { projectId });
  }

  scriptingCreate(projectId: number, script: WireScript): Promise<Script> {
    return this.ipc.invoke<Script>('preproduction_scripting_create', { projectId, script });
  }

  scriptingSave(projectId: number, script: WireScript): Promise<void> {
    return this.ipc.invoke<void>('preproduction_scripting_save', { projectId, script });
  }

  scriptingCastSave(projectId: number, cast: CastMember[]): Promise<void> {
    return this.ipc.invoke<void>('preproduction_scripting_cast_save', { projectId, cast });
  }

  scriptingUnitSave(projectId: number, unit: WireUnit): Promise<ScriptUnit> {
    return this.ipc.invoke<ScriptUnit>('preproduction_scripting_unit_save', { projectId, unit });
  }
}
