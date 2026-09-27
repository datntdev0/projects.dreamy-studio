import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Icon } from '@components/icon';
import { Resizer } from '@components/resizer';
import { UnitRailService } from '@layout/unit-rail.service';
import { CoreModule } from '@shared/core.module';

import { Character, CharacterContext } from '../character.models';
import { isReady, readyCount } from '../character.rules';
import { CharacterService } from '../character.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-character-rail',
  host: { 'data-testid': 'character-rail', class: 'contents' },
  imports: [Icon, Resizer, CoreModule],
  templateUrl: './rail.component.html',
})
export class CharacterRail {
  private readonly characters = inject(CharacterService);
  protected readonly rail = inject(UnitRailService);

  readonly ctx = input.required<CharacterContext>();
  readonly isReady = isReady;
  readonly readyCount = readyCount;

  select(character: Character): void {
    this.characters.selectCharacter(this.ctx().projectId, character.id);
  }

  add(): void {
    this.characters.addCharacter(this.ctx().projectId);
  }
}
