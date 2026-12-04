import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { CastMember, Script, WireScript, WireUnit } from './models/scripting.models';

@Injectable({ providedIn: 'root' })
export class ScriptingStoreService {
  private readonly ipc = inject(DesktopIpcService);

  scriptingGet(projectId: number): Promise<Script | null> {
    return this.ipc.invoke<Script | null>('preproduction_scripting_get', { projectId });
  }

  scriptingSave(projectId: number, script: WireScript): Promise<void> {
    return this.ipc.invoke<void>('preproduction_scripting_save', { projectId, script });
  }

  scriptingCastSave(projectId: number, extraCast: CastMember[]): Promise<void> {
    return this.ipc.invoke<void>('preproduction_scripting_cast_save', { projectId, extraCast });
  }

  scriptingUnitSave(projectId: number, unit: WireUnit, seq: number): Promise<void> {
    return this.ipc.invoke<void>('preproduction_scripting_unit_save', { projectId, unit, seq });
  }
}
