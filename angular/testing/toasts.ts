import { ToastService } from '@shared/toast/toast.service';

export function lastToast(toasts: ToastService): { message: string; tone: string } | undefined {
  return toasts.items().at(-1);
}
