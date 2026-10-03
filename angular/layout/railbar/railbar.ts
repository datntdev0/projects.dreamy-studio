import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { SettingsDialogsService } from '@features/settings/settings.dialogs.service';
import { WorkflowContextService } from '@services/workflow-context.service';
import { CoreModule } from '@shared/core.module';

import { PIPELINES_TAB_ID, RAIL_ITEMS, WORKFLOWS_TAB_ID } from '../layout.models';
import { LayoutService } from '../layout.service';
import { TabsService } from '../tabs.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-railbar',
  host: { class: 'contents' },
  imports: [Icon, CoreModule],
  templateUrl: './railbar.html',
})
export class Railbar {
  readonly layout = inject(LayoutService);
  readonly settingsDialog = inject(SettingsDialogsService);
  readonly tabs = inject(TabsService);
  readonly workflows = inject(WorkflowContextService);
  readonly pipelinesTabId = PIPELINES_TAB_ID;
  readonly workflowsTabId = WORKFLOWS_TAB_ID;
  readonly items = RAIL_ITEMS;
}
