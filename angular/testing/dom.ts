import { ComponentFixture } from '@angular/core/testing';
import { vi } from 'vitest';

export function all(fixture: ComponentFixture<unknown>, testId: string): HTMLElement[] {
  const root = fixture.nativeElement as HTMLElement;
  return Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`));
}

export function eventually(
  fixture: ComponentFixture<unknown>,
  assertion: () => void,
): Promise<void> {
  return vi.waitFor(() => {
    fixture.detectChanges();
    assertion();
  });
}

export function find(fixture: ComponentFixture<unknown>, testId: string): HTMLElement | null {
  return all(fixture, testId)[0] ?? null;
}

export async function flush(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
}

export async function press(fixture: ComponentFixture<unknown>, testId: string): Promise<void> {
  const host = find(fixture, testId);
  if (!host) {
    throw new Error(`nothing to press for ${testId}`);
  }
  const target = host.matches('button') ? host : host.querySelector('button');
  (target ?? host).click();
  await flush(fixture);
}

export function states(fixture: ComponentFixture<unknown>, testId: string): (string | null)[] {
  return all(fixture, testId).map((element) => element.getAttribute('data-state'));
}

export function text(fixture: ComponentFixture<unknown>, testId: string): string {
  return (find(fixture, testId)?.textContent ?? '').replace(/\s+/g, ' ').trim();
}
