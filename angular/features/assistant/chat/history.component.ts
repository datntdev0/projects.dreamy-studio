import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { AssistantSessionSummary } from '@services/models/assistant.models';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';
import { fieldValue } from '@shared/utils/dom';

import { AssistantScopeFilter } from '../assistant.models';
import { dayKey, matchesScopeFilter, matchesSessionQuery } from '../assistant.rules';
import { parseScopeFilter, scopeFilterValue, shortStamp } from '../assistant.rules';
import { AssistantService } from '../assistant.service';
import { AssistantChatHeader } from './header.component';
import { AssistantChatScopePicker } from './scope-picker.component';

type DayGroup = 'today' | 'yesterday' | 'week' | 'older';

interface SessionGroup {
  key: DayGroup;
  labelKey: LanguageKey;
  sessions: AssistantSessionSummary[];
}

const DAY_GROUPS: DayGroup[] = ['today', 'yesterday', 'week', 'older'];

const DAY_KEYS: Record<DayGroup, LanguageKey> = {
  today: 'assistant.history.today',
  yesterday: 'assistant.history.yesterday',
  week: 'assistant.history.week',
  older: 'assistant.history.older',
};

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-assistant-chat-history',
  imports: [Button, Icon, CoreModule, AssistantChatHeader, AssistantChatScopePicker],
  templateUrl: './history.component.html',
  host: { 'data-testid': 'assistant-chat-history', class: 'contents' },
})
export class AssistantChatHistory {
  readonly assistant = inject(AssistantService);
  readonly query = signal('');
  readonly filter = signal<AssistantScopeFilter>('all');
  readonly visible = computed(this.buildVisible.bind(this));
  readonly groups = computed(this.buildGroups.bind(this));
  readonly filterActive = computed(this.buildFilterActive.bind(this));

  filterValue(): string {
    return scopeFilterValue(this.filter());
  }

  stampOf(session: AssistantSessionSummary): string {
    return shortStamp(session.updatedAt, new Date());
  }

  isActive(session: AssistantSessionSummary): boolean {
    return this.assistant.active()?.id === session.id;
  }

  onQuery(event: Event): void {
    this.query.set(fieldValue(event));
  }

  onFilter(value: string): void {
    this.filter.set(parseScopeFilter(value));
  }

  clearFilters(): void {
    this.query.set('');
    this.filter.set('all');
  }

  remove(session: AssistantSessionSummary): void {
    void this.assistant.confirmDelete(session.id);
  }

  private buildFilterActive(): boolean {
    return this.query().trim() !== '' || this.filter() !== 'all';
  }

  private buildVisible(): AssistantSessionSummary[] {
    const out: AssistantSessionSummary[] = [];
    for (const session of this.assistant.sessions()) {
      if (
        matchesScopeFilter(session, this.filter()) &&
        matchesSessionQuery(session, this.query())
      ) {
        out.push(session);
      }
    }
    return out;
  }

  private buildGroups(): SessionGroup[] {
    const now = new Date();
    const buckets = new Map<DayGroup, AssistantSessionSummary[]>();
    for (const session of this.visible()) {
      const key = dayKey(session.updatedAt, now);
      buckets.set(key, [...(buckets.get(key) ?? []), session]);
    }
    const out: SessionGroup[] = [];
    for (const key of DAY_GROUPS) {
      const sessions = buckets.get(key);
      if (sessions) {
        out.push({ key, labelKey: DAY_KEYS[key], sessions });
      }
    }
    return out;
  }
}
