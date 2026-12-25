import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Toast } from '@shared/toast/toast.component';

import { ToastItem, ToastTone } from './toast.models';
import { ToastService } from './toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-toast-host',
  imports: [Toast],
  templateUrl: './toast-host.component.html',
  host: { 'data-testid': 'toast-host' },
})
export class ToastHost {
  private readonly toasts = inject(ToastService);

  readonly items = this.toasts.items;

  act(item: ToastItem): void {
    this.toasts.dismiss(item.id);
    item.action?.run();
  }

  isSticky(tone: ToastTone): boolean {
    return this.toasts.isSticky(tone);
  }

  dismiss(id: number): void {
    this.toasts.dismiss(id);
  }
}
