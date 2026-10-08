import { Injectable, signal } from '@angular/core';

import { AssistantScope, AssistantStartRequest } from './models/assistant.models';

@Injectable({ providedIn: 'root' })
export class AssistantContextService {
  private readonly request = signal<AssistantStartRequest | null>(null);

  readonly startRequest = this.request.asReadonly();

  startWith(scope: AssistantScope, draft = ''): void {
    this.request.set({ seq: (this.request()?.seq ?? 0) + 1, scope, draft });
  }
}
