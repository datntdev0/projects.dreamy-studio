import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CoreModule } from '@shared/core.module';

import { AudiobookContext } from '../audiobook.models';
import { AudiobookProductionEmpty } from './empty.component';
import { AudiobookProductionListen } from './listen.component';
import { AudiobookProductionSegment } from './segment.component';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-audiobook-production-list',
  host: { 'data-testid': 'audiobook-production-list', class: 'contents' },
  imports: [
    CoreModule,
    AudiobookProductionSegment,
    AudiobookProductionEmpty,
    AudiobookProductionListen,
  ],
  templateUrl: './list.component.html',
})
export class AudiobookProductionList {
  readonly ctx = input.required<AudiobookContext>();
}
