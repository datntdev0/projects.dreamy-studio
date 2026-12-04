import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CoreModule } from '@shared/core.module';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-library-prompts-overview-panel',
  imports: [CoreModule],
  templateUrl: './overview.panel.html',
  host: { 'data-testid': 'library-prompts-overview-panel', class: 'contents' },
})
export class LibraryPromptsOverviewPanel {}
