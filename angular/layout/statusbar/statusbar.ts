import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { AppInfo } from '@services/models/workspace.models';
import { PipelineContextService } from '@services/pipeline-context.service';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { WorkspaceStoreService } from '@services/workspace-store.service';
import { CoreModule } from '@shared/core.module';

import { LayoutService } from '../layout.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-statusbar',
  host: { class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './statusbar.html',
})
export class Statusbar implements OnInit {
  private readonly store = inject(WorkspaceStoreService);

  readonly layout = inject(LayoutService);
  readonly pipelines = inject(PipelineContextService);
  readonly workspace = inject(WorkspaceContextService).current;
  readonly info = signal<AppInfo | null>(null);

  ngOnInit(): void {
    void this.loadInfo();
  }

  private async loadInfo(): Promise<void> {
    try {
      this.info.set(await this.store.appInfo());
    } catch {
      this.info.set(null);
    }
  }
}
