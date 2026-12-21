import { inject, Injectable } from '@angular/core';
import { DesktopIpcService } from '@shared/desktop/desktop-ipc.service';

import { ProjectCatalog, ProjectInput, ProjectModuleState } from './models/project.models';
import { ProjectPatch } from './models/project.models';
import { ProjectSummary } from './models/project.models';

@Injectable({ providedIn: 'root' })
export class ProjectStoreService {
  private readonly ipc = inject(DesktopIpcService);

  projectCatalogGet(): Promise<ProjectCatalog> {
    return this.ipc.invoke<ProjectCatalog>('project_catalog_get');
  }

  projectList(): Promise<ProjectSummary[]> {
    return this.ipc.invoke<ProjectSummary[]>('project_list');
  }

  projectCreate(input: ProjectInput): Promise<ProjectSummary> {
    return this.ipc.invoke<ProjectSummary>('project_create', { input });
  }

  projectDuplicate(id: number, name: string): Promise<ProjectSummary> {
    return this.ipc.invoke<ProjectSummary>('project_duplicate', { id, name });
  }

  projectUpdate(id: number, patch: ProjectPatch): Promise<ProjectSummary> {
    return this.ipc.invoke<ProjectSummary>('project_update', { id, patch });
  }

  projectArchive(ids: number[], archived: boolean): Promise<void> {
    return this.ipc.invoke<void>('project_archive', { ids, archived });
  }

  projectDelete(ids: number[]): Promise<number> {
    return this.ipc.invoke<number>('project_delete', { ids });
  }

  projectOpen(id: number): Promise<ProjectSummary> {
    return this.ipc.invoke<ProjectSummary>('project_open', { id });
  }

  projectCoverGet(id: number): Promise<string | null> {
    return this.ipc.invoke<string | null>('project_cover_get', { id });
  }

  projectCoverSet(id: number, dataUrl: string): Promise<ProjectSummary> {
    return this.ipc.invoke<ProjectSummary>('project_cover_set', { id, dataUrl });
  }

  projectCoverClear(id: number): Promise<ProjectSummary> {
    return this.ipc.invoke<ProjectSummary>('project_cover_clear', { id });
  }

  projectModules(projectId: number): Promise<ProjectModuleState[] | null> {
    return this.ipc.invoke<ProjectModuleState[] | null>('project_modules', { projectId });
  }

  projectImageCount(projectId: number): Promise<number> {
    return this.ipc.invoke<number>('project_image_count', { projectId });
  }
}
