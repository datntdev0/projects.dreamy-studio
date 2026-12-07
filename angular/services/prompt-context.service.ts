import { Injectable, signal } from '@angular/core';

import { defaultTemplate, defaultTemplateId, interpolate } from './models/prompt.models';
import { PromptKindId, PromptTemplate, PromptValues } from './models/prompt.models';

@Injectable({ providedIn: 'root' })
export class PromptContextService {
  private readonly custom = signal<PromptTemplate[]>([]);
  private readonly active = signal<Partial<Record<PromptKindId, string>>>({});
  private seq = 0;

  templatesOf(kind: PromptKindId): PromptTemplate[] {
    return [defaultTemplate(kind), ...this.custom().filter((item) => item.kind === kind)];
  }

  templateById(kind: PromptKindId, id: string): PromptTemplate {
    return this.templatesOf(kind).find((item) => item.id === id) ?? defaultTemplate(kind);
  }

  activeId(kind: PromptKindId): string {
    const id = this.active()[kind] ?? defaultTemplateId(kind);
    return this.templateById(kind, id).id;
  }

  activeOf(kind: PromptKindId): PromptTemplate {
    return this.templateById(kind, this.activeId(kind));
  }

  render(kind: PromptKindId, values: PromptValues): string {
    return interpolate(this.activeOf(kind).body, values).trim();
  }

  setActive(kind: PromptKindId, id: string): void {
    this.active.update((active) => ({ ...active, [kind]: id }));
  }

  duplicate(kind: PromptKindId, sourceId: string, name: string): string {
    const source = this.templateById(kind, sourceId);
    this.seq += 1;
    const id = `custom-${this.seq}`;
    const copy: PromptTemplate = { id, kind, name, body: source.body, builtin: false };
    this.custom.update((items) => [...items, copy]);
    return id;
  }

  rename(id: string, name: string): void {
    const clean = name.trim();
    if (clean) {
      this.updateCustom(id, (item) => ({ ...item, name: clean }));
    }
  }

  updateBody(id: string, body: string): void {
    this.updateCustom(id, (item) => ({ ...item, body }));
  }

  remove(id: string): void {
    this.custom.update((items) => items.filter((item) => item.id !== id));
    this.active.update((active) =>
      Object.fromEntries(Object.entries(active).filter(([, value]) => value !== id)),
    );
  }

  private updateCustom(id: string, change: (item: PromptTemplate) => PromptTemplate): void {
    this.custom.update((items) => items.map((item) => (item.id === id ? change(item) : item)));
  }
}
