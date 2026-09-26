import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';

import { BackendMessage } from '../settings.backend.models';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-settings-backend-status',
  imports: [Icon, CoreModule],
  templateUrl: './backend-status.component.html',
  host: {
    class: 'agents-msg text-body-sm text-break text-muted',
    role: 'status',
    '[class.is-ok]': "message().tone === 'ok'",
    '[class.is-warn]': "message().tone === 'warn'",
    '[attr.data-testid]': "testid() || 'settings-backend-status'",
  },
})
export class SettingsBackendStatus {
  readonly message = input.required<BackendMessage>();
  readonly testid = input('');
}
