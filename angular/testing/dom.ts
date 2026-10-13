import { ComponentFixture } from '@angular/core/testing';
import { vi } from 'vitest';

export function all(fixture: ComponentFixture<unknown>, testId: string): HTMLElement[] {
  const root = fixture.nativeElement as HTMLElement;
  return Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`));
}

export async function commit(fixture: ComponentFixture<unknown>, testId: string): Promise<void> {
  const field = find(fixture, testId);
  if (!field) {
    throw new Error(`nothing to commit for ${testId}`);
  }
  field.dispatchEvent(new Event('change', { bubbles: true }));
  await flush(fixture);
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

export function isDisabled(
  fixture: ComponentFixture<unknown>,
  testId: string,
): boolean | undefined {
  const host = find(fixture, testId);
  const target = host?.matches('button') ? host : host?.querySelector('button');
  return (target as HTMLButtonElement | null | undefined)?.disabled;
}

export async function pick(
  fixture: ComponentFixture<unknown>,
  pickerTestId: string,
  value: string,
): Promise<void> {
  const option = find(fixture, pickerTestId)?.querySelector<HTMLElement>(
    `[data-testid="picker-option"][data-value="${value}"]`,
  );
  if (!option) {
    throw new Error(`no option ${value} in ${pickerTestId}`);
  }
  option.click();
  await flush(fixture);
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

export async function type(
  fixture: ComponentFixture<unknown>,
  testId: string,
  value: string,
): Promise<void> {
  const field = find(fixture, testId) as HTMLInputElement | null;
  if (!field) {
    throw new Error(`nothing to type into for ${testId}`);
  }
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await flush(fixture);
}
