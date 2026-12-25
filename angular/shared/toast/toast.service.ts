import { Injectable, signal } from '@angular/core';

import { ToastAction, ToastItem, ToastTone } from './toast.models';

const ACTION_LIFETIME_MS = 6000;
const TOAST_LIFETIME_MS = 3800;

function isSticky(tone: ToastTone): boolean {
  return tone === 'danger';
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  private nextId = 1;

  readonly items = signal<ToastItem[]>([]);

  show(message: string, tone: ToastTone = 'success', action?: ToastAction): void {
    const id = this.nextId++;
    this.items.set([
      ...this.items(),
      action ? { id, message, tone, action } : { id, message, tone },
    ]);
    if (!isSticky(tone)) {
      const lifetime = action ? ACTION_LIFETIME_MS : TOAST_LIFETIME_MS;
      setTimeout(this.dismiss.bind(this, id), lifetime);
    }
  }

  isSticky(tone: ToastTone): boolean {
    return isSticky(tone);
  }

  dismiss(id: number): void {
    const next: ToastItem[] = [];
    for (const item of this.items()) {
      if (item.id !== id) {
        next.push(item);
      }
    }
    this.items.set(next);
  }
}
