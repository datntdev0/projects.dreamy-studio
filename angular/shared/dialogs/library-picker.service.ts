import { Injectable, signal } from '@angular/core';

// prettier-ignore
import { LibraryPickerItem, LibraryPickerOptions, LibraryPickerRequest } from './library-picker.models';

@Injectable({ providedIn: 'root' })
export class LibraryPickerService {
  private nextId = 1;

  readonly current = signal<LibraryPickerRequest | null>(null);

  open(options: LibraryPickerOptions): void {
    this.current.set({ id: this.nextId++, options });
  }

  pick(item: LibraryPickerItem): void {
    const request = this.current();
    this.close();
    request?.options.onPick(item);
  }

  close(): void {
    this.current.set(null);
  }
}
