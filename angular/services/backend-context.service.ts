import { computed, Injectable, signal } from '@angular/core';

import { TtsModel } from './models/backend.models';

@Injectable({ providedIn: 'root' })
export class BackendContextService {
  readonly localModels = signal<TtsModel[]>([]);
  readonly remoteModels = signal<TtsModel[]>([]);
  readonly remoteActive = signal(false);
  readonly activeModels = computed(this.buildActiveModels.bind(this));

  private buildActiveModels(): TtsModel[] {
    return this.remoteActive() ? this.remoteModels() : this.localModels();
  }
}
