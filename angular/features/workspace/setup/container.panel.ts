import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { WorkspaceStepsCard } from '../_components/steps-card.component';
import { WorkspaceSetupService } from '../workspace.setup.service';
import { WorkspaceSetupCard } from './card.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-workspace-setup-panel',
  imports: [Button, Icon, CoreModule, WorkspaceSetupCard, WorkspaceStepsCard],
  templateUrl: './container.panel.html',
  host: { 'data-testid': 'workspace-setup-panel', class: 'contents' },
})
export class WorkspaceSetupPanel {
  private readonly setup = inject(WorkspaceSetupService);

  readonly stage = this.setup.stage;
  readonly state = this.setup.setup;
  readonly startup = this.setup.startup;
  readonly startupFailed = computed(this.buildStartupFailed.bind(this));

  pauseSetup(): void {
    void this.setup.pause();
  }

  runSetup(): void {
    void this.setup.runSetup();
  }

  importPackage(): void {
    void this.setup.importPackage();
  }

  continueToStartup(): void {
    void this.setup.continueToStartup();
  }

  retryStartup(): void {
    void this.setup.runStartup();
  }

  openLogs(): void {
    void this.setup.openLogs();
  }

  quit(): void {
    void this.setup.quit();
  }

  private buildStartupFailed(): boolean {
    return this.startup().status === 'failed';
  }
}
