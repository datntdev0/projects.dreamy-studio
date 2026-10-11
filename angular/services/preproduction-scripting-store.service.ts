import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import {
  CastCandidate,
  CastMember,
  Script,
  ScriptUnit,
  WireScript,
  WireUnit,
} from './models/scripting.models';

@Injectable({ providedIn: 'root' })
export class ScriptingStoreService {
  private readonly ipc = inject(DesktopIpcService);

  scriptingGet(projectId: number): Promise<Script | null> {
    return this.ipc.invoke<Script | null>('preproduction_scripting_get', { projectId });
  }

  scriptingDelete(projectId: number): Promise<void> {
    return this.ipc.invoke<void>('preproduction_scripting_delete', { projectId });
  }

  scriptingCreate(projectId: number, script: WireScript): Promise<Script> {
    return this.ipc.invoke<Script>('preproduction_scripting_create', { projectId, script });
  }

  scriptingSave(projectId: number, script: WireScript): Promise<void> {
    return this.ipc.invoke<void>('preproduction_scripting_save', { projectId, script });
  }

  scriptingCastAdd(projectId: number, name: string): Promise<CastMember[]> {
    return this.ipc.invoke<CastMember[]>('preproduction_scripting_cast_add', { projectId, name });
  }

  scriptingCastRename(projectId: number, id: string, name: string): Promise<CastMember[]> {
    return this.ipc.invoke<CastMember[]>('preproduction_scripting_cast_rename', {
      projectId,
      id,
      name,
    });
  }

  scriptingCastRemove(projectId: number, id: string): Promise<CastMember[]> {
    return this.ipc.invoke<CastMember[]>('preproduction_scripting_cast_remove', { projectId, id });
  }

  scriptingCastImport(projectId: number, candidates: CastCandidate[]): Promise<CastMember[]> {
    return this.ipc.invoke<CastMember[]>('preproduction_scripting_cast_import', {
      projectId,
      candidates,
    });
  }

  scriptingUnitSave(projectId: number, unit: WireUnit): Promise<ScriptUnit> {
    return this.ipc.invoke<ScriptUnit>('preproduction_scripting_unit_save', { projectId, unit });
  }
}
