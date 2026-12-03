import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class WorkspaceDialogsService {
  readonly switchDialogOpen = signal(false);
  readonly switchNotice = signal<string | null>(null);

  openSwitchDialog(): void {
    this.switchDialogOpen.set(true);
  }

  closeSwitchDialog(): void {
    this.switchDialogOpen.set(false);
  }
}
