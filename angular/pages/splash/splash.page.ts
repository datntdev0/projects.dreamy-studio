import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { WorkspaceLoadingPanel } from '@features/workspace/loading/container.panel';
import { WorkspaceOpenPanel } from '@features/workspace/open/container.panel';
import { WorkspaceSetupPanel } from '@features/workspace/setup/container.panel';
import { WorkspaceService } from '@features/workspace/workspace.service';
import { WorkspaceSetupService } from '@features/workspace/workspace.setup.service';
import { AppInfo } from '@services/models/workspace.models';
import { WorkspaceStoreService } from '@services/workspace-store.service';
import { CoreModule } from '@shared/core.module';

import { SplashTools } from './splash-tools.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-splash-page',
  imports: [
    CoreModule,
    SplashTools,
    WorkspaceLoadingPanel,
    WorkspaceOpenPanel,
    WorkspaceSetupPanel,
  ],
  templateUrl: './splash.page.html',
})
export class SplashPage implements OnInit {
  private readonly workspace = inject(WorkspaceService);
  private readonly store = inject(WorkspaceStoreService);
  private readonly setup = inject(WorkspaceSetupService);

  readonly info = signal<AppInfo | null>(null);
  readonly state = this.workspace.state;
  readonly stage = this.setup.stage;

  ngOnInit(): void {
    void this.begin();
  }

  private async begin(): Promise<void> {
    const info = await this.loadInfo();
    await this.setup.begin(info?.version ?? '');
  }

  private async loadInfo(): Promise<AppInfo | null> {
    try {
      const info = await this.store.appInfo();
      this.info.set(info);
      return info;
    } catch {
      this.info.set(null);
      return null;
    }
  }
}
